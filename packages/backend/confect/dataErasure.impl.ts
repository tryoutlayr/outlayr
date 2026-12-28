import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import type { Docs } from "./_generated/docs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    ActionCtx,
    DatabaseReader,
    DatabaseWriter,
    MutationCtx,
    MutationRunner,
    QueryRunner,
    Scheduler,
} from "./_generated/services";
import bankAccountsTable from "./_generated/tables/bankAccounts";
import dataErasuresTable from "./_generated/tables/dataErasures";
import profileInvitesTable from "./_generated/tables/profileInvites";
import profileMembersTable from "./_generated/tables/profileMembers";
import profilesTable from "./_generated/tables/profiles";
import syncStateTable from "./_generated/tables/syncState";
import { configuredClients, isAlreadyDisconnected } from "./banking";
import bankingSpec from "./banking.spec";
import spec from "./dataErasure.spec";
import { PURGE_BATCH, releaseObject } from "./lib/account";
import { requireUserId } from "./lib/auth";
import { tryOpenGrant } from "./lib/bankGrant";
import { decryptStoredToken } from "./lib/betterAuth";
import { notionConfig } from "./lib/config";
import { dieAsConvexError } from "./lib/convexError";
import { outboundHttp } from "./lib/http";
import { MONEY_TABLES, scheduleCellRefresh } from "./lib/ledgerCells";
import { blankRow, everShared, isBlank, predates, skewOf, syncStateOf, noteErasedDevices } from "./lib/ledgerErasure";
import { isReferenced } from "./lib/profileLedger";
import { refsTo } from "./lib/refsTo";
import { liveUser, refuseWhileDeleting, seqCounter } from "./lib/syncGuards";
import { SYNCED_TABLE_HANDLES } from "./lib/syncTableHandles";
import type { SyncedHandle } from "./lib/syncTableHandles";
import { SYNCED_TABLES } from "./lib/syncTables";
import type { SyncedTable } from "./lib/syncTables";
import { readUnion } from "./lib/tableUnion";
import { NOTION_PROVIDER_ID, revokeToken } from "./notion";
import notionSpec from "./notion.spec";
import oriChatsSpec from "./oriChats.spec";
import { COPY_BATCH } from "./sharedReports";
import { syncOwner } from "./sync";
import voiceEntrySpec from "./voiceEntry.spec";

const refs = refsTo({
    banking: bankingSpec,
    dataErasure: spec,
    notion: notionSpec,
    oriChats: oriChatsSpec,
    voiceEntry: voiceEntrySpec,
});

type Job = Docs["dataErasures"];

/** Each can take 2,001 deletes of the 16,000 a transaction has. */
const GRANT_BATCH = 6;

/** Few, because each is looked for in every ledger that could still name it. */
const PHOTO_BATCH = 20;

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

const ownProfileIds = Effect.fn("DataErasure.ownProfileIds")(function* ownProfileIds(userId: string) {
    const reader = yield* DatabaseReader;
    const [registered, synced] = yield* Effect.all([
        reader
            .table(profilesTable)
            .index("by_user_and_seq", (q) => q.eq("userId", userId))
            .collect(),
        // A profile's rows can arrive before its registry row does.
        reader
            .table(syncStateTable)
            .index("by_user", (q) => q.gt("userId", `${userId}:`).lt("userId", `${userId};`))
            .collect(),
    ]);
    return [
        ...new Set([
            ...registered.map((row) => row.localId),
            ...synced.map((state) => state.userId.slice(userId.length + 1)),
        ]),
    ];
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
            // The projection holds balances, and nothing rewrites it until the cells do.
            yield* table.patch(state._id, { accountProjection: null, erasedAt: at });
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

/** The rows go now, so no pull files anything more. What the provider needs to end each link comes back. */
const takeBanks = Effect.fn("DataErasure.takeBanks")(function* takeBanks(userId: string, at: number) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const scheduler = yield* Scheduler;
    const rows = yield* reader
        .table(bankAccountsTable)
        .index("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
        .collect();
    for (const row of rows) {
        yield* writer.table(bankAccountsTable).delete(row._id);
        yield* scheduler.runAfter(Duration.zero, refs.internal.banking.dropBankEntries, { bankAccountId: row._id });
    }
    return rows
        .filter((row) => row.status !== "disconnected")
        .map((row) => ({
            accountId: row.accountId,
            connection: row.connection ?? null,
            grant: row.grant ?? null,
            provider: row.provider,
        }));
});

const decodeNotionLink = Schema.decodeUnknownOption(
    Schema.Struct({ accessToken: Schema.optional(Schema.NullOr(Schema.String)), createdAt: Schema.Number })
);

const takeNotion = Effect.fn("DataErasure.takeNotion")(function* takeNotion(userId: string, at: number) {
    const ctx = yield* MutationCtx;
    // The adapter answers `any`.
    const links: { readonly page: readonly unknown[] } = yield* Effect.promise(() =>
        ctx.runQuery(components.betterAuth.adapter.findMany, {
            model: "account",
            paginationOpts: { cursor: null, numItems: NOTION_LINKS },
            where: [
                { field: "userId", operator: "eq", value: userId },
                { field: "providerId", operator: "eq", value: NOTION_PROVIDER_ID },
            ],
        })
    );
    const old = links.page.flatMap((link) => {
        const decoded = decodeNotionLink(link);
        return Option.isSome(decoded) && decoded.value.createdAt < at ? [decoded.value] : [];
    });
    // A person has one link. If it is newer than the erase, it stays.
    if (old.length === 0) {
        return [];
    }
    yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.notion.forget, { userId });
    return old.flatMap(({ accessToken }) => (accessToken ? [accessToken] : []));
});

const advance = Effect.fn("DataErasure.advance")(function* advance(
    { _id: jobId, run }: Pick<Job, "_id" | "run">,
    changes: Partial<Pick<Job, "after" | "ledgers" | "stage" | "table">>
) {
    const now = yield* Clock.currentTimeMillis;
    yield* (yield* DatabaseWriter).table(dataErasuresTable).patch(jobId, { ...changes, dueAt: now + STEP_OVERDUE_MS });
    yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.dataErasure.step, { jobId, run });
});

const erase = FunctionImpl.make(
    spec,
    "erase",
    Effect.fn("DataErasure.erase")(
        function* erase({ before }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            yield* refuseWhileDeleting(userId);
            const at = Math.min(before, yield* Clock.currentTimeMillis);
            const job = yield* jobOf(userId);
            const done = (yield* syncStateOf(userId))?.erasedAt;
            if (done !== undefined && done >= at) {
                return job === null || job.stage === "services" ? yield* sharedProfileIds(userId) : null;
            }
            const banks = yield* takeBanks(userId, at);
            const notionTokens = yield* takeNotion(userId, at);
            yield* closeWebhooks(userId, at);
            const start = {
                after: 0,
                at,
                attempts: 0,
                banks: [...(job?.banks ?? []), ...banks],
                dueAt: 0,
                ledgers: yield* markLedgers(userId, at),
                notionTokens: [...(job?.notionTokens ?? []), ...notionTokens],
                run: (job?.run ?? 0) + 1,
                stage: "access" as const,
                table: 0,
                userId,
            };
            const jobs = (yield* DatabaseWriter).table(dataErasuresTable);
            const jobId = job?._id ?? (yield* jobs.insert(start));
            if (job !== null) {
                yield* jobs.patch(job._id, start);
            }
            yield* advance({ _id: jobId, run: start.run }, {});
            const scheduler = yield* Scheduler;
            yield* scheduler.runAfter(Duration.zero, refs.internal.oriChats.forgetUser, { before: at, userId });
            const identity = yield* Effect.promise(() => ctx.auth.getUserIdentity());
            if (identity !== null) {
                yield* scheduler.runAfter(Duration.zero, refs.internal.voiceEntry.forgetUser, {
                    userId: identity.tokenIdentifier,
                });
            }
            return null;
        },
        Effect.catchTags({ AccountDeleting: dieAsConvexError, Unauthenticated: dieAsConvexError }),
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
    { after, at }: Job,
    ledgerKey: string,
    table: SyncedTable
) {
    const rows = yield* (yield* readUnion<SyncedHandle>(SYNCED_TABLE_HANDLES[table]))
        .index("by_user_and_seq", (q) => q.eq("userId", ledgerKey).gt("seq", after))
        .take(PURGE_BATCH);
    const counter = yield* seqCounter(ledgerKey);
    const now = yield* Clock.currentTimeMillis;
    const movedCells: number[] = [];
    const writers = new Set<string>();
    let { nextSeq } = counter;
    for (const row of rows) {
        const kept =
            isBlank(row) ||
            !predates(at, row, skewOf(counter.clocks, row.deviceId)) ||
            (table === "profiles" && "localId" in row && (yield* everShared(row.localId)));
        if (kept) {
            continue;
        }
        if (moneyTables.has(table) && "date" in row) {
            movedCells.push(row.date);
        }
        writers.add(row.deviceId);
        yield* blankRow(table, row, { now, seq: nextSeq });
        nextSeq += 1;
    }
    yield* counter.advanceTo(nextSeq, moneyTables.has(table) ? movedCells : undefined);
    yield* noteErasedDevices(ledgerKey, writers);
    yield* scheduleCellRefresh(ledgerKey, counter.cells, movedCells);
    return rows.length < PURGE_BATCH ? null : (rows.at(-1)?.seq ?? null);
});

/** What the server keeps beside a ledger's rows. True once none is left. */
const dropLedgerRecords = Effect.fn("DataErasure.dropLedgerRecords")(function* dropLedgerRecords(
    ledgerKey: string,
    at: number
) {
    const { db } = yield* MutationCtx;
    const batches = yield* Effect.promise(() =>
        Promise.all([
            // Copies of the rows, however new: the next read builds them again.
            db
                .query("ledgerWindows")
                .withIndex("by_userId", (q) => q.eq("userId", ledgerKey))
                .take(COPY_BATCH),
            db
                .query("merchantRules")
                .withIndex("by_userId", (q) => q.eq("userId", ledgerKey).lt("_creationTime", at))
                .take(PURGE_BATCH),
            db
                .query("convertedPayments")
                .withIndex("by_userId", (q) => q.eq("userId", ledgerKey).lt("_creationTime", at))
                .take(PURGE_BATCH),
            db
                .query("enrichmentJobs")
                .withIndex("by_user_device_and_status", (q) => q.eq("userId", ledgerKey))
                .filter((q) => q.lt(q.field("_creationTime"), at))
                .take(PURGE_BATCH),
            db
                .query("budgetAlertMarks")
                .withIndex("by_ledger_and_budget", (q) => q.eq("ledgerKey", ledgerKey))
                .filter((q) => q.lt(q.field("_creationTime"), at))
                .take(PURGE_BATCH),
            db
                .query("budgetAlertChecks")
                .withIndex("by_ledger", (q) => q.eq("ledgerKey", ledgerKey).lt("_creationTime", at))
                .take(PURGE_BATCH),
        ])
    );
    const rows = batches.flat();
    yield* Effect.promise(() => Promise.all(rows.map((row) => db.delete(row._id))));
    return rows.length === 0;
});

const eraseLedgers = Effect.fn("DataErasure.eraseLedgers")(function* eraseLedgers(job: Job) {
    const [ledgerKey, ...rest] = job.ledgers;
    if (ledgerKey === undefined) {
        return { stage: "account" as const };
    }
    const table = SYNCED_TABLES[job.table];
    if (table !== undefined) {
        const after = yield* eraseRows(job, ledgerKey, table);
        return after === null ? { after: 0, table: job.table + 1 } : { after };
    }
    return (yield* dropLedgerRecords(ledgerKey, job.at)) ? { after: 0, ledgers: rest, table: 0 } : {};
});

const dropAccountRecords = Effect.fn("DataErasure.dropAccountRecords")(function* dropAccountRecords({
    at,
    userId,
}: Job) {
    const { db } = yield* MutationCtx;
    for (const table of ["webhookDeliveries", "webhookEvents", "inboundWrites", "mcpCreateRequests"] as const) {
        const rows = yield* Effect.promise(() =>
            db
                .query(table)
                .withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", at))
                .take(PURGE_BATCH)
        );
        if (rows.length > 0) {
            yield* Effect.promise(() => Promise.all(rows.map((row) => db.delete(row._id))));
            return false;
        }
    }
    const reports = yield* Effect.promise(() =>
        db
            .query("sharedReports")
            .withIndex("by_userId_and_reportId", (q) => q.eq("userId", userId))
            .filter((q) => q.lt(q.field("_creationTime"), at))
            .take(COPY_BATCH)
    );
    yield* Effect.promise(() => Promise.all(reports.map((row) => db.delete(row._id))));
    return reports.length === 0;
});

/** Every ledger that may still name one of the person's photos, a shared profile they left included. */
const ledgersWithPhotos = Effect.fn("DataErasure.ledgersWithPhotos")(function* ledgersWithPhotos(userId: string) {
    const memberships = yield* (yield* DatabaseReader)
        .table(profileMembersTable)
        .index("by_memberId_and_leftAt", (q) => q.eq("memberId", userId))
        .collect();
    return [
        userId,
        ...(yield* ownProfileIds(userId)).map((profileId) => syncOwner(userId, profileId)),
        ...memberships.map((row) => syncOwner(row.ownerId, row.profileId)),
    ];
});

const releaseUnnamed = Effect.fn("DataErasure.releaseUnnamed")(function* releaseUnnamed(
    photo: Docs["photoSizes"],
    ledgers: readonly string[]
) {
    const ctx = yield* MutationCtx;
    for (const ledgerKey of ledgers) {
        if (yield* isReferenced(ledgerKey, photo.key)) {
            return;
        }
    }
    yield* releaseObject(ctx, photo.key);
    yield* Effect.promise(() => ctx.db.delete(photo._id));
});

const erasePhotos = Effect.fn("DataErasure.erasePhotos")(function* erasePhotos({ after, at, userId }: Job) {
    const { db } = yield* MutationCtx;
    const photos = yield* Effect.promise(() =>
        db
            .query("photoSizes")
            .withIndex("by_user", (q) => q.eq("userId", userId).gt("_creationTime", after).lt("_creationTime", at))
            .take(PHOTO_BATCH)
    );
    const ledgers = yield* ledgersWithPhotos(userId);
    for (const photo of photos) {
        yield* releaseUnnamed(photo, ledgers);
    }
    return photos.at(-1)?._creationTime ?? null;
});

const dropPhoto = FunctionImpl.make(
    spec,
    "dropPhoto",
    Effect.fn("DataErasure.dropPhoto")(function* dropPhoto({ key, userId }) {
        const { db } = yield* MutationCtx;
        const photo = yield* Effect.promise(() =>
            db
                .query("photoSizes")
                .withIndex("by_key", (q) => q.eq("key", key))
                .first()
        );
        if (photo?.userId === userId) {
            yield* releaseUnnamed(photo, yield* ledgersWithPhotos(userId));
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
        return { banks, notionTokens: job.notionTokens };
    }, Effect.orDie)
);

const endBank = Effect.fn("DataErasure.endBank")(function* endBank(
    bank: Job["banks"][number],
    clients: Effect.Success<ReturnType<typeof configuredClients>>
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
            // It opens for nobody any more, so no retry can do better.
            yield* Console.error(`[erase] cannot open the ${bank.provider} grant for ${bank.accountId}`);
            return true;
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

const endNotion = Effect.fn("DataErasure.endNotion")(function* endNotion(sealed: string) {
    const ctx = yield* ActionCtx;
    const config = yield* notionConfig;
    if (Option.isNone(config)) {
        yield* Console.warn("[erase] cannot revoke Notion: not configured");
        return false;
    }
    const token = yield* Effect.tryPromise(() => decryptStoredToken(ctx, sealed)).pipe(Effect.option);
    if (Option.isNone(token)) {
        yield* Console.error("[erase] cannot open the Notion token");
        return true;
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
                if (!(yield* endBank(bank, clients))) {
                    banks.push(bank);
                }
            }
            for (const token of held.notionTokens) {
                if (!(yield* endNotion(token))) {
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
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(erase),
    Layer.provide(step),
    Layer.provide(dropPhoto),
    Layer.provide(heldServices),
    Layer.provide(endServices),
    Layer.provide(keepServices),
    Layer.provide(resume),
    GroupImpl.finalize
);
