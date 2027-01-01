import { getDocumentSize } from "convex/values";
import type { Value } from "convex/values";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import type { Id, TableNames } from "../convex/_generated/dataModel";
import type { Docs } from "./_generated/docs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    ActionCtx,
    DatabaseReader,
    DatabaseWriter,
    MutationCtx,
    MutationRunner,
    QueryCtx,
    QueryRunner,
    Scheduler,
} from "./_generated/services";
import bankAccountsTable from "./_generated/tables/bankAccounts";
import dataErasuresTable from "./_generated/tables/dataErasures";
import profileInvitesTable from "./_generated/tables/profileInvites";
import syncStateTable from "./_generated/tables/syncState";
import { configuredClients, isAlreadyDisconnected, isBankRow } from "./banking";
import spec from "./dataErasure.spec";
import { dropMapped, PURGE_BATCH } from "./lib/account";
import { refuseOther, requireUserId } from "./lib/auth";
import { eraseBankEmails } from "./lib/bankEmailRows";
import { tryOpenGrant } from "./lib/bankGrant";
import { decryptStoredToken } from "./lib/betterAuth";
import { notionConfig } from "./lib/config";
import { dieAsConvexError } from "./lib/convexError";
import { isStillNamed, ledgersWithPhotos, ownProfileIds, photosPerPage } from "./lib/erasedPhotos";
import { outboundHttp } from "./lib/http";
import { MONEY_TABLES, scheduleCellRefresh } from "./lib/ledgerCells";
import {
    blankRow,
    erasureOf,
    everShared,
    isOwed,
    noteErasedDevices,
    putBackStarters,
    syncStateOf,
} from "./lib/ledgerErasure";
import type { Erasure } from "./lib/ledgerErasure";
import { refsTo } from "./lib/refsTo";
import { componentProvider, storageSetup } from "./lib/storageSetup";
import { liveUser, refuseWhileDeleting, seqCounter } from "./lib/syncGuards";
import { SYNCED_TABLE_HANDLES } from "./lib/syncTableHandles";
import type { SyncedHandle } from "./lib/syncTableHandles";
import { SYNCED_TABLES } from "./lib/syncTables";
import type { SyncedTable } from "./lib/syncTables";
import { readUnion } from "./lib/tableUnion";
import { deleteThreadBatch, forgetCaptures } from "./lib/voiceThreads";
import { notionAccountWhere, revokeToken } from "./notion";
import oriChatsSpec from "./oriChats.spec";
import { UPLOAD_WEIGH_DELAY_SECONDS } from "./photos";
import { syncOwner } from "./sync";

const refs = refsTo({
    dataErasure: spec,
    oriChats: oriChatsSpec,
});

type Job = Docs["dataErasures"];

/** Each can take 2,001 deletes of the 16,000 a transaction has. */
const GRANT_BATCH = 6;

/** What a transaction can surely read, however long each row is: a note has no limit. */
const PAGE = { cursor: null, maximumBytesRead: 4 * 1024 * 1024, numItems: PURGE_BATCH };

const PHOTO_BATCH = 20;

const DUE_PHOTOS = 100;

const RESUME_BATCH = 20;

const NOTION_LINKS = 10;

/** Longer than a step takes, so the cron only picks up one that broke. */
const STEP_OVERDUE_MS = Duration.toMillis(Duration.minutes(5));

const RETRY_AFTER = [
    Duration.minutes(1),
    Duration.minutes(5),
    Duration.minutes(30),
    Duration.hours(2),
    Duration.hours(12),
];

const moneyTables = new Set<string>(MONEY_TABLES);

const jobOf = Effect.fn("DataErasure.jobOf")(function* jobOf(userId: string) {
    const job = yield* (yield* DatabaseReader)
        .table(dataErasuresTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .first();
    return Option.getOrNull(job);
});

/** Null once a repeat took over, or the job is finished. */
const currentJob = Effect.fn("DataErasure.currentJob")(function* currentJob({
    jobId,
    run,
}: {
    readonly jobId: Job["_id"];
    readonly run: number;
}) {
    const job = yield* (yield* DatabaseReader)
        .table(dataErasuresTable)
        .get(jobId)
        .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
    return job?.run === run ? job : null;
});

const sharedProfileIds = Effect.fn("DataErasure.sharedProfileIds")(function* sharedProfileIds(userId: string) {
    const shared: string[] = [];
    for (const profileId of yield* ownProfileIds(userId)) {
        if (yield* everShared(profileId)) {
            shared.push(profileId);
        }
    }
    return shared;
});

/** From here on the server refuses every row from before `at`, so nothing comes back while the rest is erased. */
const markLedgers = Effect.fn("DataErasure.markLedgers")(function* markLedgers(userId: string, at: number) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const ledgers = [userId];
    const unshared = new Set<string>();
    for (const profileId of yield* ownProfileIds(userId)) {
        if (!(yield* everShared(profileId))) {
            unshared.add(profileId);
            ledgers.push(syncOwner(userId, profileId));
        }
    }
    for (const key of ledgers) {
        const state = yield* syncStateOf(key);
        const table = writer.table(syncStateTable);
        if (state !== null) {
            yield* table.patch(state._id, {
                // It holds balances, and nothing rewrites it until the cells do.
                accountProjection: null,
                erasedAt: at,
                erasedClocks: state.clocks,
            });
        } else if (key === userId) {
            yield* table.insert({ erasedAt: at, nextSeq: 1, userId });
        }
    }
    // An invite nobody took would otherwise still open the emptied profile to someone.
    const invites = yield* reader
        .table(profileInvitesTable)
        .index("by_ownerId", (q) => q.eq("ownerId", userId))
        .collect();
    for (const invite of invites) {
        if (unshared.has(invite.profileId)) {
            yield* writer.table(profileInvitesTable).delete(invite._id);
        }
    }
    return ledgers;
});

const closeWebhooks = Effect.fn("DataErasure.closeWebhooks")(function* closeWebhooks(userId: string, at: number) {
    const { db } = yield* MutationCtx;
    for (const table of ["webhookEndpoints", "webhookTokens"] as const) {
        const rows = yield* Effect.promise(() =>
            db
                .query(table)
                .withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
                .collect()
        );
        for (const row of rows) {
            yield* Effect.promise(() => db.delete(row._id));
        }
    }
});

/** Only our copy of the access goes; nothing is ended at Mercado Pago. `takeBanks` takes the row it files through. */
const dropMercadoPago = Effect.fn("DataErasure.dropMercadoPago")(function* dropMercadoPago(userId: string, at: number) {
    const { db } = yield* MutationCtx;
    for (const table of ["mercadopagoLinks", "mercadopagoSignIns"] as const) {
        const rows = yield* Effect.promise(() =>
            db
                .query(table)
                .withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
                .collect()
        );
        for (const row of rows) {
            yield* Effect.promise(() => db.delete(row._id));
        }
    }
});

/** The rows go now, so no pull files anything more. What the provider needs to end each link comes back. */
const takeBanks = Effect.fn("DataErasure.takeBanks")(function* takeBanks(userId: string, at: number) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const rows = yield* reader
        .table(bankAccountsTable)
        .index("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
        .collect();
    for (const row of rows) {
        yield* writer.table(bankAccountsTable).delete(row._id);
    }
    const banks = rows
        .filter(isBankRow)
        .filter((row) => row.status !== "disconnected" || row.releasing === true)
        .map((row) => ({
            accountId: row.accountId,
            connection: row.connection ?? null,
            grant: row.grant ?? null,
            provider: row.provider,
        }));
    return { bankRows: rows.map((row) => row._id), banks };
});

const decodeNotionLink = Schema.decodeUnknownOption(
    Schema.Struct({ accessToken: Schema.optional(Schema.NullOr(Schema.String)) })
);

const takeNotion = Effect.fn("DataErasure.takeNotion")(function* takeNotion(userId: string, at: number) {
    const ctx = yield* MutationCtx;
    const paginationOpts = { cursor: null, numItems: NOTION_LINKS };
    const where = [...notionAccountWhere(userId), { field: "createdAt", operator: "lt" as const, value: at }];
    // The adapter answers `any`.
    const links: { readonly page: readonly unknown[] } = yield* Effect.promise(() =>
        ctx.runQuery(components.betterAuth.adapter.findMany, { model: "account", paginationOpts, where })
    );
    if (links.page.length > 0) {
        yield* Effect.promise(async () => {
            // SAFETY: as in `deleteAuthRows` (`accountDeletion.impl.ts`); one page clears a user's single Notion link.
            await ctx.runMutation(
                components.betterAuth.adapter.deleteMany as never,
                { input: { model: "account", where }, paginationOpts } as never
            );
        });
    }
    return links.page.flatMap((link) => {
        const accessToken = Option.getOrUndefined(decodeNotionLink(link))?.accessToken;
        return accessToken ? [accessToken] : [];
    });
});

const advance = Effect.fn("DataErasure.advance")(function* advance(
    { _id: jobId, run }: Pick<Job, "_id" | "run">,
    changes: Partial<Pick<Job, "after" | "ledgers" | "stage" | "table">>
) {
    const now = yield* Clock.currentTimeMillis;
    yield* (yield* DatabaseWriter).table(dataErasuresTable).patch(jobId, { ...changes, dueAt: now + STEP_OVERDUE_MS });
    yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.dataErasure.step, { jobId, run });
});

const hasBegun = Effect.fn("DataErasure.hasBegun")(function* hasBegun(userId: string, at: number) {
    const done = (yield* syncStateOf(userId))?.erasedAt;
    return done !== undefined && done >= at;
});

const leftAlone = Effect.fn("DataErasure.leftAlone")(function* leftAlone(userId: string, job: Job | null) {
    // The chats and the rest go on after that, and the phone waits for its chats by itself.
    return job?.stage === "access" || job?.stage === "ledgers" ? null : yield* sharedProfileIds(userId);
});

const erase = FunctionImpl.make(
    spec,
    "erase",
    Effect.fn("DataErasure.erase")(
        function* erase({ before, starters, userId: whose }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            yield* refuseOther(userId, whose);
            yield* refuseWhileDeleting(userId);
            const at = Math.min(before, yield* Clock.currentTimeMillis);
            if (yield* hasBegun(userId, at)) {
                return at;
            }
            const job = yield* jobOf(userId);
            const { bankRows, banks } = yield* takeBanks(userId, at);
            const notionTokens = yield* takeNotion(userId, at);
            yield* dropMercadoPago(userId, at);
            yield* closeWebhooks(userId, at);
            yield* eraseBankEmails(userId, at);
            const identity = yield* Effect.promise(() => ctx.auth.getUserIdentity());
            const start = {
                after: 0,
                at,
                attempts: 0,
                bankRows: [...(job?.bankRows ?? []), ...bankRows],
                banks: [...(job?.banks ?? []), ...banks],
                dueAt: 0,
                ledgers: yield* markLedgers(userId, at),
                notionTokens: [...(job?.notionTokens ?? []), ...notionTokens],
                run: (job?.run ?? 0) + 1,
                stage: "access" as const,
                starters: starters ?? [],
                table: 0,
                userId,
                voiceKey: identity?.tokenIdentifier ?? null,
            };
            const jobs = (yield* DatabaseWriter).table(dataErasuresTable);
            const jobId = job?._id ?? (yield* jobs.insert(start));
            if (job !== null) {
                yield* jobs.patch(job._id, start);
            }
            yield* advance({ _id: jobId, run: start.run }, {});
            return at;
        },
        Effect.catchTags({
            AccountDeleting: dieAsConvexError,
            OtherAccount: dieAsConvexError,
            Unauthenticated: dieAsConvexError,
        }),
        Effect.orDie
    )
);

const emptied = FunctionImpl.make(
    spec,
    "emptied",
    Effect.fn("DataErasure.emptied")(
        function* emptied({ before, userId: whose }) {
            const userId = yield* requireUserId(yield* QueryCtx);
            yield* refuseOther(userId, whose);
            if (!(yield* hasBegun(userId, before))) {
                // "Not yet" would have the phone wait for good. This has it send the erase again.
                return yield* Effect.die(new Error("No erase to wait for"));
            }
            return yield* leftAlone(userId, yield* jobOf(userId));
        },
        Effect.catchTags({ OtherAccount: dieAsConvexError, Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const revokeAgents = Effect.fn("DataErasure.revokeAgents")(function* revokeAgents({ at, userId }: Job) {
    const ctx = yield* MutationCtx;
    const grants = yield* Effect.promise(() => ctx.runQuery(components.mcp.grants.list, { userId }));
    const old = grants.filter((grant) => grant._creationTime < at);
    for (const grant of old.slice(0, GRANT_BATCH)) {
        yield* Effect.promise(() => ctx.runMutation(components.mcp.grants.revoke, { grantId: grant._id, userId }));
    }
    return old.length <= GRANT_BATCH;
});

/** One page of one table. Answers where the next page of that table starts, or null when it has no more. */
const eraseRows = Effect.fn("DataErasure.eraseRows")(function* eraseRows(
    after: number,
    ledgerKey: string,
    table: SyncedTable,
    erasure: Erasure
) {
    const { isDone, page: rows } = yield* (yield* readUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[table]))
        .index("by_user_and_seq", (q) => q.eq("userId", ledgerKey).gt("seq", after))
        .paginate(PAGE);
    const counter = yield* seqCounter(ledgerKey);
    const movedCells: number[] = [];
    const writers = new Set<string>();
    let { nextSeq } = counter;
    for (const row of rows) {
        const kept =
            !isOwed(erasure, row) || (table === "profiles" && "localId" in row && (yield* everShared(row.localId)));
        if (kept) {
            continue;
        }
        if (moneyTables.has(table) && "date" in row) {
            movedCells.push(row.date);
        }
        writers.add(row.deviceId);
        yield* blankRow(table, row, { at: erasure.at, seq: nextSeq });
        nextSeq += 1;
    }
    yield* counter.advanceTo(nextSeq, moneyTables.has(table) ? movedCells : undefined);
    yield* noteErasedDevices(ledgerKey, writers);
    yield* scheduleCellRefresh(ledgerKey, counter.cells, movedCells);
    return isDone ? null : (rows.at(-1)?.seq ?? null);
});

/** `PAGE` for the rest, since a transaction may only paginate once. */
const takePage = <Row extends Record<string, Value>>(rows: AsyncIterable<Row>) =>
    Effect.promise(async () => {
        const page: Row[] = [];
        let bytes = 0;
        for await (const row of rows) {
            page.push(row);
            bytes += getDocumentSize(row);
            if (page.length === PAGE.numItems || bytes >= PAGE.maximumBytesRead) {
                break;
            }
        }
        return page;
    });

/** What the server keeps beside a ledger's rows. True once none is left. */
const dropLedgerRecords = Effect.fn("DataErasure.dropLedgerRecords")(function* dropLedgerRecords(
    ledgerKey: string,
    at: number
) {
    const { db } = yield* MutationCtx;
    // One table at a time: a page of each together could read more than a transaction may.
    const pages = [
        // Copies of the rows, however new: the next read builds them again.
        () => db.query("ledgerWindows").withIndex("by_userId", (q) => q.eq("userId", ledgerKey)),
        () =>
            db.query("merchantRules").withIndex("by_userId", (q) => q.eq("userId", ledgerKey).lt("_creationTime", at)),
        () =>
            db
                .query("convertedPayments")
                .withIndex("by_userId", (q) => q.eq("userId", ledgerKey).lt("_creationTime", at)),
        () =>
            db
                .query("enrichmentJobs")
                .withIndex("by_user_device_and_status", (q) => q.eq("userId", ledgerKey))
                .filter((q) => q.lt(q.field("_creationTime"), at)),
        () =>
            db
                .query("budgetAlertMarks")
                .withIndex("by_ledger_and_budget", (q) => q.eq("ledgerKey", ledgerKey))
                .filter((q) => q.lt(q.field("_creationTime"), at)),
        () =>
            db
                .query("budgetAlertChecks")
                .withIndex("by_ledger", (q) => q.eq("ledgerKey", ledgerKey).lt("_creationTime", at)),
    ];
    for (const page of pages) {
        const rows = yield* takePage<{ _id: Id<TableNames> }>(page());
        if (rows.length > 0) {
            yield* Effect.promise(() => Promise.all(rows.map((row) => db.delete(row._id))));
            return false;
        }
    }
    return true;
});

/** Someone may have joined it by now, from the owner's side or theirs. It is as if the erase had never named it. */
const leaveShared = Effect.fn("DataErasure.leaveShared")(function* leaveShared(ledgerKey: string) {
    const state = yield* syncStateOf(ledgerKey);
    if (state !== null) {
        yield* (yield* DatabaseWriter)
            .table(syncStateTable)
            .patch(state._id, { erasedAt: undefined, erasedClocks: undefined });
    }
});

const eraseLedgers = Effect.fn("DataErasure.eraseLedgers")(function* eraseLedgers(job: Job) {
    const [ledgerKey, ...rest] = job.ledgers;
    if (ledgerKey === undefined) {
        return { stage: "account" as const };
    }
    if (ledgerKey !== job.userId && (yield* everShared(ledgerKey.slice(job.userId.length + 1)))) {
        yield* leaveShared(ledgerKey);
        return { after: 0, ledgers: rest, table: 0 };
    }
    const state = yield* syncStateOf(ledgerKey);
    const erasure = state === null ? null : erasureOf(state);
    const table = SYNCED_TABLES[job.table];
    if (erasure !== null && table !== undefined) {
        const after = yield* eraseRows(job.after, ledgerKey, table, erasure);
        if (after !== null) {
            return { after };
        }
        if (table === "categories" && ledgerKey === job.userId) {
            const counter = yield* seqCounter(ledgerKey);
            const names = new Map(job.starters.map(({ id, name }) => [id, name]));
            yield* counter.advanceTo(yield* putBackStarters(ledgerKey, { at: job.at, seq: counter.nextSeq }, names));
        }
        return { after: 0, table: job.table + 1 };
    }
    return (yield* dropLedgerRecords(ledgerKey, job.at)) ? { after: 0, ledgers: rest, table: 0 } : {};
});

const dropVoice = Effect.fn("DataErasure.dropVoice")(function* dropVoice(voiceKey: string, at: number) {
    const { db } = yield* MutationCtx;
    const drained = yield* forgetCaptures(db, voiceKey, at);
    const thread = yield* Effect.promise(() =>
        db
            .query("voiceThreads")
            .withIndex("by_userId", (q) => q.eq("userId", voiceKey).lt("_creationTime", at))
            .first()
    );
    if (thread !== null) {
        yield* deleteThreadBatch(db, thread._id);
    }
    return drained && thread === null;
});

/** Each chat goes in one transaction with the record that drains it, so none is left once no row is. */
const dropChats = Effect.fn("DataErasure.dropChats")(function* dropChats(userId: string, at: number) {
    const { db } = yield* MutationCtx;
    const { runMutation } = yield* MutationRunner;
    const left = yield* Effect.promise(() =>
        db
            .query("oriChats")
            .withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
            .first()
    );
    if (left !== null) {
        yield* runMutation(refs.internal.oriChats.forgetUser, { before: at, userId });
    }
    return left === null;
});

const dropAccountRecords = Effect.fn("DataErasure.dropAccountRecords")(function* dropAccountRecords({
    at,
    bankRows,
    userId,
    voiceKey,
}: Job) {
    const { db } = yield* MutationCtx;
    if (!(yield* dropChats(userId, at)) || (voiceKey !== null && !(yield* dropVoice(voiceKey, at)))) {
        return false;
    }
    for (const bankAccountId of bankRows) {
        const entries = yield* takePage(
            db.query("bankEntries").withIndex("by_bankAccountId", (q) => q.eq("bankAccountId", bankAccountId))
        );
        if (entries.length > 0) {
            yield* Effect.promise(() => Promise.all(entries.map((row) => db.delete(row._id))));
            return false;
        }
    }
    for (const table of [
        "webhookDeliveries",
        "webhookEvents",
        "inboundWrites",
        "mcpCreateRequests",
        "mcpPhotoLinks",
        "bankEmailRaw",
    ] as const) {
        const rows = yield* takePage<{ _id: Id<typeof table> }>(
            db.query(table).withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
        );
        if (rows.length > 0) {
            yield* Effect.promise(() => Promise.all(rows.map((row) => db.delete(row._id))));
            return false;
        }
    }
    for (const table of ["bankEmailMessages", "bankEmailSenders", "emailEntries"] as const) {
        const rows = yield* takePage<{ _id: Id<typeof table> }>(
            db
                .query(table)
                .withIndex("by_userId", (q) => q.eq("userId", userId))
                .filter((q) => q.lt(q.field("_creationTime"), at))
        );
        if (rows.length > 0) {
            yield* Effect.promise(() => Promise.all(rows.map((row) => db.delete(row._id))));
            return false;
        }
    }
    const reports = yield* takePage(
        db
            .query("sharedReports")
            .withIndex("by_userId_and_reportId", (q) => q.eq("userId", userId))
            .filter((q) => q.lt(q.field("_creationTime"), at))
    );
    yield* Effect.promise(() => Promise.all(reports.map((row) => db.delete(row._id))));
    return reports.length === 0;
});

/** Its record stays, to look again once no upload link handed out before can still work. */
const markUnnamed = Effect.fn("DataErasure.markUnnamed")(function* markUnnamed(
    photo: Docs["photoSizes"],
    ledgers: readonly string[]
) {
    const { db } = yield* MutationCtx;
    const isNamed = yield* isStillNamed(photo.key, ledgers);
    const goneBy = isNamed ? undefined : (yield* Clock.currentTimeMillis) + UPLOAD_WEIGH_DELAY_SECONDS * 1000;
    yield* Effect.promise(() => db.patch(photo._id, { goneBy }));
    return !isNamed;
});

const erasePhotos = Effect.fn("DataErasure.erasePhotos")(function* erasePhotos({ after, at, userId }: Job) {
    const { db } = yield* MutationCtx;
    const ledgers = yield* ledgersWithPhotos(userId);
    const photos = yield* Effect.promise(() =>
        db
            .query("photoSizes")
            .withIndex("by_user", (q) => q.eq("userId", userId).gt("_creationTime", after).lt("_creationTime", at))
            .take(Math.min(PHOTO_BATCH, photosPerPage(ledgers)))
    );
    const keys: string[] = [];
    for (const photo of photos) {
        if (yield* markUnnamed(photo, ledgers)) {
            keys.push(photo.key);
        }
    }
    if (keys.length > 0) {
        yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.dataErasure.releasePhotos, { keys, userId });
    }
    return photos.at(-1)?._creationTime ?? null;
});

const photoSizeOf = Effect.fn("DataErasure.photoSizeOf")(function* photoSizeOf(key: string) {
    const { db } = yield* MutationCtx;
    return yield* Effect.promise(() =>
        db
            .query("photoSizes")
            .withIndex("by_key", (q) => q.eq("key", key))
            .first()
    );
});

const dropPhoto = FunctionImpl.make(
    spec,
    "dropPhoto",
    Effect.fn("DataErasure.dropPhoto")(function* dropPhoto({ key, userId }) {
        const photo = yield* photoSizeOf(key);
        if (photo?.userId !== userId || !(yield* markUnnamed(photo, yield* ledgersWithPhotos(userId)))) {
            return false;
        }
        yield* dropMapped(yield* MutationCtx, key);
        return true;
    }, Effect.orDie)
);

/** Looks who names it right before the delete: an entry can have taken it since whoever asked for this looked. */
const releasePhoto = Effect.fn("DataErasure.releasePhoto")(function* releasePhoto(photo: {
    readonly key: string;
    readonly userId: string;
}) {
    const { runMutation } = yield* MutationRunner;
    const ctx = yield* ActionCtx;
    const provider = componentProvider(yield* storageSetup);
    const released = yield* runMutation(refs.internal.dataErasure.dropPhoto, photo);
    if (released) {
        yield* Effect.tryPromise(() =>
            ctx.runAction(components.storage.objects.removeNow, { key: photo.key, provider })
        ).pipe(Effect.catchCause((cause) => Effect.logWarning("[erase] photo not deleted yet", cause)));
    }
    return released;
});

const releasePhotos = FunctionImpl.make(
    spec,
    "releasePhotos",
    Effect.fn("DataErasure.releasePhotos")(function* releasePhotos({ keys, userId }) {
        for (const key of keys) {
            yield* releasePhoto({ key, userId });
        }
        return null;
    }, Effect.orDie)
);

const duePhotos = FunctionImpl.make(
    spec,
    "duePhotos",
    Effect.fn("DataErasure.duePhotos")(function* duePhotos() {
        const { db } = yield* QueryCtx;
        const now = yield* Clock.currentTimeMillis;
        const due = yield* Effect.promise(() =>
            db
                .query("photoSizes")
                .withIndex("by_goneBy", (q) => q.gt("goneBy", 0).lt("goneBy", now))
                .take(DUE_PHOTOS)
        );
        return due.map(({ key, userId }) => ({ key, userId }));
    }, Effect.orDie)
);

const forgetPhoto = FunctionImpl.make(
    spec,
    "forgetPhoto",
    Effect.fn("DataErasure.forgetPhoto")(function* forgetPhoto({ key }) {
        const photo = yield* photoSizeOf(key);
        // Asked for again meanwhile, it is a new photo's.
        if (photo?.goneBy !== undefined) {
            const { db } = yield* MutationCtx;
            yield* Effect.promise(() => db.delete(photo._id));
        }
        return null;
    }, Effect.orDie)
);

/** Only the store can say a photo is gone, so each is let go of again until it does. */
const endPhotos = FunctionImpl.make(
    spec,
    "endPhotos",
    Effect.fn("DataErasure.endPhotos")(function* endPhotos() {
        const ctx = yield* ActionCtx;
        const { runMutation } = yield* MutationRunner;
        const { runQuery } = yield* QueryRunner;
        const provider = componentProvider(yield* storageSetup);
        for (const photo of yield* runQuery(refs.internal.dataErasure.duePhotos, {})) {
            const { key } = photo;
            const stored = yield* Effect.tryPromise(() =>
                ctx.runAction(components.storage.objects.confirmUpload, { key, provider })
            ).pipe(Effect.option);
            const released = yield* releasePhoto(photo);
            if (released && Option.isSome(stored) && stored.value.kind === "missing") {
                yield* runMutation(refs.internal.dataErasure.forgetPhoto, { key });
            }
        }
        return null;
    }, Effect.orDie)
);

const step = FunctionImpl.make(
    spec,
    "step",
    Effect.fn("DataErasure.step")(function* step(args) {
        const job = yield* currentJob(args);
        if (job === null) {
            return null;
        }
        // Deleting the account erases the rest by itself, but knows nothing of the links held here.
        const stage = (yield* liveUser(job.userId)) === null ? "services" : job.stage;
        switch (stage) {
            case "access": {
                yield* advance(job, (yield* revokeAgents(job)) ? { stage: "ledgers" } : {});
                return null;
            }
            case "ledgers": {
                yield* advance(job, yield* eraseLedgers(job));
                return null;
            }
            case "account": {
                yield* advance(job, (yield* dropAccountRecords(job)) ? { after: 0, stage: "photos" } : {});
                return null;
            }
            case "photos": {
                const after = yield* erasePhotos(job);
                yield* advance(job, after === null ? { stage: "services" } : { after });
                return null;
            }
            case "services": {
                const jobs = (yield* DatabaseWriter).table(dataErasuresTable);
                if (job.banks.length + job.notionTokens.length === 0) {
                    yield* jobs.delete(job._id);
                    return null;
                }
                const wait = RETRY_AFTER[job.attempts] ?? Duration.days(1);
                const now = yield* Clock.currentTimeMillis;
                // Counted before it runs, so one that never answers is tried again as well.
                yield* jobs.patch(job._id, {
                    attempts: job.attempts + 1,
                    dueAt: now + Duration.toMillis(wait),
                    stage: "services",
                });
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.dataErasure.endServices, args);
                return null;
            }
            default: {
                return stage satisfies never;
            }
        }
    }, Effect.orDie)
);

const heldServices = FunctionImpl.make(
    spec,
    "heldServices",
    Effect.fn("DataErasure.heldServices")(function* heldServices(args) {
        const job = yield* currentJob(args);
        if (job === null) {
            return null;
        }
        const accounts = (yield* DatabaseReader).table(bankAccountsTable);
        const banks: Job["banks"][number][] = [];
        for (const bank of job.banks) {
            const { accountId, connection, provider } = bank;
            const sharing = yield* (
                connection === null
                    ? accounts.index("by_provider_and_accountId", (q) =>
                          q.eq("provider", provider).eq("accountId", accountId)
                      )
                    : accounts.index("by_provider_and_connection", (q) =>
                          q.eq("provider", provider).eq("connection", connection)
                      )
            ).collect();
            if (!sharing.some((row) => row.status !== "disconnected")) {
                banks.push(bank);
            }
        }
        return { attempts: job.attempts, banks, notionTokens: job.notionTokens };
    }, Effect.orDie)
);

/**
 * A server set up with the wrong secret opens nothing either, so a token gets a week of daily tries to open. What still
 * does not by then opens for nobody.
 */
const giveUpOn = Effect.fn("DataErasure.giveUpOn")(function* giveUpOn(held: string, attempts: number) {
    const isLast = attempts > RETRY_AFTER.length + 7;
    yield* Console.error(isLast ? `[erase] gave up on ${held}: it never opened` : `[erase] cannot open ${held}`);
    return isLast;
});

const endBank = Effect.fn("DataErasure.endBank")(function* endBank(
    bank: Job["banks"][number],
    clients: Effect.Success<ReturnType<typeof configuredClients>>,
    attempts: number
) {
    const provider = clients.find(({ name }) => name === bank.provider)?.client;
    if (provider === undefined) {
        yield* Console.warn(`[erase] cannot disconnect ${bank.provider}: not configured`);
        return false;
    }
    let { grant } = bank;
    if (grant !== null) {
        const opened = yield* tryOpenGrant(yield* ActionCtx, grant);
        if (Option.isNone(opened)) {
            return yield* giveUpOn(`the ${bank.provider} grant for ${bank.accountId}`, attempts);
        }
        grant = opened.value;
    }
    return yield* provider.disconnect({ grant, id: bank.accountId }).pipe(
        Effect.as(true),
        Effect.catchTags({
            BankingError: (error) =>
                isAlreadyDisconnected(error)
                    ? Effect.succeed(true)
                    : Console.warn("[erase] bank disconnect failed", error).pipe(Effect.as(false)),
        })
    );
});

const endNotion = Effect.fn("DataErasure.endNotion")(function* endNotion(sealed: string, attempts: number) {
    const ctx = yield* ActionCtx;
    const config = yield* notionConfig;
    if (Option.isNone(config)) {
        yield* Console.warn("[erase] cannot revoke Notion: not configured");
        return false;
    }
    const token = yield* Effect.tryPromise(() => decryptStoredToken(ctx, sealed)).pipe(Effect.option);
    if (Option.isNone(token)) {
        return yield* giveUpOn("the Notion token", attempts);
    }
    return yield* revokeToken(Redacted.make(token.value), config.value.clientId, config.value.clientSecret).pipe(
        Effect.as(true),
        Effect.catchTags({
            NotionError: (error) =>
                error.reason === "revoked"
                    ? Effect.succeed(true)
                    : Console.warn("[erase] Notion revoke failed", error).pipe(Effect.as(false)),
        })
    );
});

const endServices = FunctionImpl.make(
    spec,
    "endServices",
    Effect.fn("DataErasure.endServices")(
        function* endServices(args) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const held = yield* runQuery(refs.internal.dataErasure.heldServices, args);
            if (held === null) {
                return null;
            }
            const clients = yield* configuredClients();
            const banks: Job["banks"][number][] = [];
            const notionTokens: string[] = [];
            // One at a time, and each failure alone: a bank that is down must not keep Notion linked.
            for (const bank of held.banks) {
                if (!(yield* endBank(bank, clients, held.attempts))) {
                    banks.push(bank);
                }
            }
            for (const token of held.notionTokens) {
                if (!(yield* endNotion(token, held.attempts))) {
                    notionTokens.push(token);
                }
            }
            yield* runMutation(refs.internal.dataErasure.keepServices, { ...args, banks, notionTokens });
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

/** What failed stays for the next try. With nothing left the job is finished. */
const keepServices = FunctionImpl.make(
    spec,
    "keepServices",
    Effect.fn("DataErasure.keepServices")(function* keepServices({ banks, notionTokens, ...args }) {
        const job = yield* currentJob(args);
        if (job === null) {
            return null;
        }
        const jobs = (yield* DatabaseWriter).table(dataErasuresTable);
        yield* banks.length + notionTokens.length === 0
            ? jobs.delete(job._id)
            : jobs.patch(job._id, { banks, notionTokens });
        return null;
    }, Effect.orDie)
);

const resume = FunctionImpl.make(
    spec,
    "resume",
    Effect.fn("DataErasure.resume")(function* resume() {
        const now = yield* Clock.currentTimeMillis;
        const overdue = yield* (yield* DatabaseReader)
            .table(dataErasuresTable)
            .index("by_dueAt", (q) => q.lt("dueAt", now))
            .take(RESUME_BATCH);
        for (const job of overdue) {
            yield* advance(job, {});
        }
        yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.dataErasure.endPhotos, {});
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(erase),
    Layer.provide(emptied),
    Layer.provide(step),
    Layer.provide(Layer.mergeAll(dropPhoto, releasePhotos, duePhotos, forgetPhoto, endPhotos)),
    Layer.provide(heldServices),
    Layer.provide(endServices),
    Layer.provide(keepServices),
    Layer.provide(resume),
    GroupImpl.finalize
);
