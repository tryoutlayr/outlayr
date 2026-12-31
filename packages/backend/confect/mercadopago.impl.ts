import type { Cursor } from "@confect/core";
import type { Document, QueryInitializer } from "@confect/server";
import {
    accountLabel,
    authorizeUrl,
    exchangeCode,
    refreshAccess,
    searchPayments,
} from "@outlayr/banking/mercadopago/api";
import type { MercadoPagoApp } from "@outlayr/banking/mercadopago/api";
import { cursorAfter, FIRST_CURSOR, resumeFrom } from "@outlayr/banking/mercadopago/cursor";
import type { PaymentCursor } from "@outlayr/banking/mercadopago/cursor";
import { movementsOf } from "@outlayr/banking/mercadopago/transform";
import type { Direction, Movement } from "@outlayr/banking/mercadopago/transform";
import { decimalsFor } from "@outlayr/money/currency";
import { DAY_MS } from "@outlayr/money/ledger-zone";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import type { MercadopagoLinksDoc } from "./_generated/docs";
import type { Id } from "./_generated/id";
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
import bankEntriesTable from "./_generated/tables/bankEntries";
import mercadopagoLinksTable from "./_generated/tables/mercadopagoLinks";
import mercadopagoSignInsTable from "./_generated/tables/mercadopagoSignIns";
import transactionsTable from "./_generated/tables/transactions";
import bankGrantsSpec from "./bankGrants.spec";
import { bankEntryKey } from "./banking";
import bankingSpec from "./banking.spec";
import { optionalUserId, requireUserId, Unauthenticated } from "./lib/auth";
import { mercadoPagoConfig } from "./lib/config";
import { outboundHttp } from "./lib/http";
import { refreshMirror } from "./lib/refreshMirror";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";
import { liveUser } from "./lib/syncGuards";
import { challengeFor, decodeGrant, encodeGrant, randomToken, refusals, refuse } from "./mercadopago";
import type { Grant } from "./mercadopago";
import spec from "./mercadopago.spec";
import { isPro, requirePro } from "./revenuecat";

const refs = refsTo({ bankGrants: bankGrantsSpec, banking: bankingSpec, mercadopago: spec });

const MINUTE_MS = 60 * 1000;
const SIGN_IN_MS = 10 * MINUTE_MS;
const SYNC_EVERY_MS = 15 * MINUTE_MS;
// As long as an action may run, so a sync that outlives its lease is already dead.
const LEASE_MS = 10 * MINUTE_MS;
const MAX_BACKOFF_MS = 6 * 60 * MINUTE_MS;
const MAX_RETRY_AFTER_MS = DAY_MS;
// Access lasts 180 days and a refresh can fail for days, so start a month ahead.
const REFRESH_AHEAD_MS = 30 * DAY_MS;
const PAGES_PER_SYNC = 20;
// Below any limit on how long an action may run, and well inside the lease.
const RUN_MS = 5 * MINUTE_MS;
// Each new entry reads the days around it to find its twin, so a page is filed in parts.
const FILE_CHUNK = 25;
const DISPATCH_BATCH = 50;
const DISPATCH_GAP_MS = 1000;
const LAPSED_SCAN = 100;
const SIGN_INS_PER_SWEEP = 200;
const RECENT_ENTRIES = 5;
// Some of the newest records may name rows the person deleted, so read a few more than are shown.
const RECENT_SCAN = 20;
const INSTITUTION = "Mercado Pago";

const getById = <A>(effect: Effect.Effect<A, Document.DocumentDecodeError | QueryInitializer.GetByIdFailure>) =>
    effect.pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));

const getByIndex = <A>(effect: Effect.Effect<A, Document.DocumentDecodeError | QueryInitializer.GetByIndexFailure>) =>
    effect.pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));

const linkOf = Effect.fn("MercadoPago.linkOf")(function* linkOf(userId: string) {
    const row = yield* (yield* DatabaseReader)
        .table(mercadopagoLinksTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .first();
    return Option.getOrNull(row);
});

const dropSignIns = Effect.fn("MercadoPago.dropSignIns")(function* dropSignIns(userId: string) {
    const writer = yield* DatabaseWriter;
    const rows = yield* (yield* DatabaseReader)
        .table(mercadopagoSignInsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .collect();
    for (const row of rows) {
        yield* writer.table(mercadopagoSignInsTable).delete(row._id);
    }
});

// The bank row goes in the same transaction, so a sync in flight has no lease left to file under.
const dropLink = Effect.fn("MercadoPago.dropLink")(function* dropLink(link: MercadopagoLinksDoc) {
    const { runMutation } = yield* MutationRunner;
    yield* (yield* DatabaseWriter).table(mercadopagoLinksTable).delete(link._id);
    yield* dropSignIns(link.userId);
    yield* runMutation(refs.internal.banking.removeAccount, { id: link.bankAccountId });
});

// The link while this run still holds it: not once it was disconnected, deleted or taken over by a later run.
const heldLink = Effect.fn("MercadoPago.heldLink")(function* heldLink(linkId: Id<"mercadopagoLinks">, lease: string) {
    const reader = yield* DatabaseReader;
    const link = yield* getById(reader.table(mercadopagoLinksTable).get(linkId));
    if (link === null) {
        return null;
    }
    const bank = yield* getById(reader.table(bankAccountsTable).get(link.bankAccountId));
    return bank?.pullLease?.token === lease ? link : null;
});

const recentEntries = Effect.fn("MercadoPago.recentEntries")(function* recentEntries(link: MercadopagoLinksDoc) {
    const reader = yield* DatabaseReader;
    const records = yield* reader
        .table(bankEntriesTable)
        .index("by_bankAccountId_and_date", (q) => q.eq("bankAccountId", link.bankAccountId), "desc")
        .take(RECENT_SCAN);
    const recent = [];
    for (const { kind, localId } of records) {
        if (recent.length === RECENT_ENTRIES) {
            break;
        }
        const entry = yield* getByIndex(
            reader.table(transactionsTable).get("by_user_and_localId", link.userId, localId)
        );
        if (kind !== undefined && entry !== null && entry.deletedAt === null && entry.currency !== null) {
            const { amount, currency, date, income, note } = entry;
            recent.push({ amount, currency, date, id: localId, income, kind, name: note });
        }
    }
    return recent;
});

const state = FunctionImpl.make(
    spec,
    "state",
    Effect.fn("MercadoPago.state")(function* state() {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalUserId(ctx);
        if (userId === null) {
            return null;
        }
        const link = yield* linkOf(userId);
        return {
            allowed: yield* isPro(ctx, userId),
            available: Option.isSome(yield* mercadoPagoConfig),
            link:
                link === null
                    ? null
                    : {
                          account: link.account,
                          imported: link.imported,
                          recent: yield* recentEntries(link),
                          status: link.status,
                          syncedAt: link.syncedAt ?? null,
                      },
        };
    }, Effect.orDie)
);

const linkingUser = Effect.fn("MercadoPago.linkingUser")(function* linkingUser() {
    const ctx = yield* ActionCtx;
    const userId = yield* optionalUserId(ctx);
    if (userId === null) {
        return yield* new Unauthenticated();
    }
    const app = yield* mercadoPagoConfig;
    if (Option.isNone(app)) {
        return yield* refuse("unavailable");
    }
    yield* requirePro(ctx, userId);
    return { app: app.value, userId };
});

const startLink = FunctionImpl.make(
    spec,
    "startLink",
    Effect.fn("MercadoPago.startLink")(
        function* startLink({ platform }) {
            const { runMutation } = yield* MutationRunner;
            const { app, userId } = yield* linkingUser();
            const signIn = { state: randomToken(), verifier: randomToken() };
            const saved = yield* runMutation(refs.internal.mercadopago.saveSignIn, {
                platform,
                stateHash: yield* sha256Hex(signIn.state),
                userId,
                verifier: yield* runMutation(refs.internal.bankGrants.seal, { grant: signIn.verifier }),
            });
            if (!saved) {
                return yield* refuse("accountDeleting");
            }
            return {
                url: authorizeUrl(app, { challenge: yield* challengeFor(signIn.verifier), state: signIn.state }),
            };
        },
        Effect.catchTags({ ProRequired: refusals.ProRequired, Unauthenticated: refusals.Unauthenticated }),
        Effect.orDie
    )
);

const finishLink = FunctionImpl.make(
    spec,
    "finishLink",
    Effect.fn("MercadoPago.finishLink")(
        function* finishLink({ code, state: returned }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const { app, userId } = yield* linkingUser();
            // Claimed before the exchange, so a state works once even if the rest fails.
            const signIn = yield* runMutation(refs.internal.mercadopago.takeSignIn, {
                stateHash: yield* sha256Hex(returned),
                userId,
            });
            if (signIn === null) {
                return yield* refuse("signInExpired");
            }
            const verifier = yield* runQuery(refs.internal.bankGrants.open, { sealed: signIn.verifier });
            const issued = yield* exchangeCode(app, { code, verifier });
            // The name is only a label, so failing to read it must not cost the link.
            const account = yield* accountLabel(issued.accessToken).pipe(
                Effect.catchTags({ MercadoPagoError: () => Effect.succeed(null) })
            );
            const saved = yield* runMutation(refs.internal.mercadopago.saveLink, {
                account,
                expiresAt: (yield* Clock.currentTimeMillis) + issued.expiresInMs,
                grant: yield* runMutation(refs.internal.bankGrants.seal, { grant: encodeGrant(issued) }),
                ownerId: issued.ownerId,
                signInId: signIn.signInId,
                userId,
            });
            if (saved === "withdrawn") {
                return yield* refuse("signInExpired");
            }
            if (saved === "deleting") {
                return yield* refuse("accountDeleting");
            }
            return saved === "otherAccount" ? yield* refuse("otherAccount") : null;
        },
        Effect.provide(outboundHttp),
        Effect.catchTags({
            MercadoPagoError: refusals.MercadoPagoError,
            ProRequired: refusals.ProRequired,
            Unauthenticated: refusals.Unauthenticated,
        }),
        Effect.orDie
    )
);

const disconnect = FunctionImpl.make(
    spec,
    "disconnect",
    Effect.fn("MercadoPago.disconnect")(
        function* disconnect() {
            const userId = yield* requireUserId(yield* MutationCtx);
            const link = yield* linkOf(userId);
            if (link === null) {
                yield* dropSignIns(userId);
                return false;
            }
            yield* dropLink(link);
            return true;
        },
        Effect.catchTags({ Unauthenticated: refusals.Unauthenticated }),
        Effect.orDie
    )
);

const saveSignIn = FunctionImpl.make(
    spec,
    "saveSignIn",
    Effect.fn("MercadoPago.saveSignIn")(function* saveSignIn({ platform, stateHash, userId, verifier }) {
        if ((yield* liveUser(userId)) === null) {
            return false;
        }
        yield* dropSignIns(userId);
        yield* (yield* DatabaseWriter).table(mercadopagoSignInsTable).insert({
            expiresAt: (yield* Clock.currentTimeMillis) + SIGN_IN_MS,
            platform,
            stateHash,
            userId,
            verifier,
        });
        return true;
    }, Effect.orDie)
);

const signInFor = Effect.fn("MercadoPago.signInFor")(function* signInFor(stateHash: string) {
    const row = yield* (yield* DatabaseReader)
        .table(mercadopagoSignInsTable)
        .index("by_stateHash", (q) => q.eq("stateHash", stateHash))
        .first();
    return Option.getOrNull(row);
});

const startedOn = FunctionImpl.make(
    spec,
    "startedOn",
    Effect.fn("MercadoPago.startedOn")(function* startedOn({ stateHash }) {
        const signIn = yield* signInFor(stateHash);
        return signIn !== null && signIn.claimed !== true && signIn.expiresAt > (yield* Clock.currentTimeMillis)
            ? signIn.platform
            : null;
    }, Effect.orDie)
);

const takeSignIn = FunctionImpl.make(
    spec,
    "takeSignIn",
    Effect.fn("MercadoPago.takeSignIn")(function* takeSignIn({ stateHash, userId }) {
        const signIn = yield* signInFor(stateHash);
        // Claimed means the code is being exchanged: a repeat must not take the row that exchange still needs.
        if (signIn === null || signIn.claimed === true) {
            return null;
        }
        const signIns = (yield* DatabaseWriter).table(mercadopagoSignInsTable);
        if (signIn.userId !== userId || signIn.expiresAt <= (yield* Clock.currentTimeMillis)) {
            // Gone for whoever brings it: a state that reached somebody else is not safe for its owner either.
            yield* signIns.delete(signIn._id);
            return null;
        }
        yield* signIns.patch(signIn._id, { claimed: true });
        return { signInId: signIn._id, verifier: signIn.verifier };
    }, Effect.orDie)
);

const saveLink = FunctionImpl.make(
    spec,
    "saveLink",
    Effect.fn("MercadoPago.saveLink")(function* saveLink({ account, expiresAt, grant, ownerId, signInId, userId }) {
        if ((yield* liveUser(userId)) === null) {
            return "deleting" as const;
        }
        const writer = yield* DatabaseWriter;
        // Gone when the person disconnected, erased their data or started over while the code was being exchanged.
        if ((yield* getById((yield* DatabaseReader).table(mercadopagoSignInsTable).get(signInId))) === null) {
            return "withdrawn" as const;
        }
        yield* writer.table(mercadopagoSignInsTable).delete(signInId);
        const now = yield* Clock.currentTimeMillis;
        const existing = yield* linkOf(userId);
        // Two accounts under one link would mix their movements, so the first has to be disconnected.
        if (existing !== null && existing.ownerId !== ownerId) {
            return "otherAccount" as const;
        }
        const access = { dueAt: now, expiresAt, failures: 0, grant };
        let linkId = existing?._id;
        if (existing === null) {
            const bankAccountId = yield* writer.table(bankAccountsTable).insert({
                // Not the Mercado Pago id: two people may link one account, and this must not tell them apart by it.
                accountId: userId,
                filesInto: null,
                institution: INSTITUTION,
                kind: "cash",
                last4: null,
                linkedAt: now,
                name: INSTITUTION,
                provider: "mercadopago",
                status: "active",
                userId,
            });
            linkId = yield* writer.table(mercadopagoLinksTable).insert({
                ...access,
                account,
                bankAccountId,
                imported: 0,
                ownerId,
                paid: FIRST_CURSOR,
                received: FIRST_CURSOR,
                status: "importing",
                userId,
            });
        } else {
            yield* writer.table(mercadopagoLinksTable).patch(existing._id, {
                ...access,
                account: account ?? existing.account,
                status: existing.syncedAt === undefined ? "importing" : "active",
            });
        }
        if (linkId !== undefined) {
            yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.mercadopago.sync, { linkId });
        }
        return "saved" as const;
    }, Effect.orDie)
);

const claimSync = FunctionImpl.make(
    spec,
    "claimSync",
    Effect.fn("MercadoPago.claimSync")(function* claimSync({ linkId }) {
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const link = yield* getById(reader.table(mercadopagoLinksTable).get(linkId));
        if (link === null || link.grant === undefined || (yield* liveUser(link.userId)) === null) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        const bank = yield* getById(reader.table(bankAccountsTable).get(link.bankAccountId));
        const taken = bank?.pullLease !== undefined && bank.pullLease.until > now;
        if (bank === null || taken || !(yield* isPro(yield* MutationCtx, link.userId))) {
            return null;
        }
        const lease = SecureRandom.uuidV4Unsafe();
        yield* writer.table(bankAccountsTable).patch(bank._id, { pullLease: { token: lease, until: now + LEASE_MS } });
        // Where a run that dies picks up; one that finishes says when the next is due.
        yield* writer.table(mercadopagoLinksTable).patch(linkId, { dueAt: now + LEASE_MS });
        const { expiresAt, grant, ownerId, paid, received } = link;
        return { accountId: bank.accountId, expiresAt, grant, lease, ownerId, paid, received };
    }, Effect.orDie)
);

const saveGrant = FunctionImpl.make(
    spec,
    "saveGrant",
    Effect.fn("MercadoPago.saveGrant")(function* saveGrant({ expiresAt, from, linkId, to }) {
        const link = yield* getById((yield* DatabaseReader).table(mercadopagoLinksTable).get(linkId));
        // A reconnection that landed meanwhile holds the newer access.
        if (link === null || link.grant !== from) {
            return false;
        }
        yield* (yield* DatabaseWriter).table(mercadopagoLinksTable).patch(linkId, { expiresAt, grant: to });
        return true;
    }, Effect.orDie)
);

const needReconnect = FunctionImpl.make(
    spec,
    "needReconnect",
    Effect.fn("MercadoPago.needReconnect")(function* needReconnect({ grant, linkId }) {
        const link = yield* getById((yield* DatabaseReader).table(mercadopagoLinksTable).get(linkId));
        if (link !== null && link.grant === grant) {
            yield* (yield* DatabaseWriter)
                .table(mercadopagoLinksTable)
                .patch(linkId, { dueAt: undefined, grant: undefined, status: "reconnect" });
        }
        return null;
    }, Effect.orDie)
);

const fileMovements = FunctionImpl.make(
    spec,
    "fileMovements",
    Effect.fn("MercadoPago.fileMovements")(function* fileMovements({ cursor, direction, lease, linkId, movements }) {
        const link = yield* heldLink(linkId, lease);
        if (link === null || (yield* liveUser(link.userId)) === null) {
            return "stopped" as const;
        }
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const { runMutation } = yield* MutationRunner;
        if (movements.length > 0) {
            const filed = yield* runMutation(refs.internal.banking.fileTransactions, {
                id: link.bankAccountId,
                lease,
                txs: movements.map(({ tx }) => tx),
            });
            if (!filed) {
                return "waiting" as const;
            }
        }
        let { imported } = link;
        for (const { kind, tx } of movements) {
            const record = yield* getByIndex(
                reader.table(bankEntriesTable).get("by_userId", link.userId, bankEntryKey("mercadopago", tx.id))
            );
            // Only a record this run created has no kind yet.
            if (record !== null && record.kind === undefined) {
                yield* writer.table(bankEntriesTable).patch(record._id, { kind });
                imported += 1;
            }
        }
        yield* writer
            .table(mercadopagoLinksTable)
            .patch(linkId, { imported, ...(cursor !== null && { [direction]: cursor }) });
        return "filed" as const;
    }, Effect.orDie)
);

const backoff = (failures: number, retryAfterMs: number) =>
    Math.max(Math.min(retryAfterMs, MAX_RETRY_AFTER_MS), Math.min(SYNC_EVERY_MS * 2 ** failures, MAX_BACKOFF_MS));

const finishSync = FunctionImpl.make(
    spec,
    "finishSync",
    Effect.fn("MercadoPago.finishSync")(function* finishSync({ lease, linkId, outcome }) {
        const link = yield* heldLink(linkId, lease);
        if (link === null) {
            return null;
        }
        const writer = yield* DatabaseWriter;
        yield* writer.table(bankAccountsTable).patch(link.bankAccountId, { pullLease: undefined });
        const patchLink = (value: Partial<Pick<MercadopagoLinksDoc, "dueAt" | "failures" | "status" | "syncedAt">>) =>
            writer.table(mercadopagoLinksTable).patch(linkId, value);
        const now = yield* Clock.currentTimeMillis;
        switch (outcome.kind) {
            case "done": {
                yield* patchLink({ dueAt: now + SYNC_EVERY_MS, failures: 0, status: "active", syncedAt: now });
                break;
            }
            case "more": {
                yield* patchLink({ dueAt: now + SYNC_EVERY_MS, failures: 0 });
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.mercadopago.sync, { linkId });
                break;
            }
            case "waiting": {
                yield* patchLink({ dueAt: now + SYNC_EVERY_MS });
                break;
            }
            case "failed": {
                yield* patchLink({
                    dueAt: now + backoff(link.failures, outcome.retryAfterMs),
                    failures: link.failures + 1,
                });
                break;
            }
            default: {
                // Whoever stopped this run already recorded why.
                break;
            }
        }
        return null;
    }, Effect.orDie)
);

interface Run {
    readonly accountId: string;
    readonly app: MercadoPagoApp;
    readonly lease: string;
    readonly linkId: Id<"mercadopagoLinks">;
    readonly ownerId: string;
}

interface Access extends Grant {
    readonly expiresAt: number;
    readonly sealed: string;
}

// Null when only a new sign-in helps, or when a newer one already replaced this access.
const refreshed = Effect.fn("MercadoPago.refreshed")(function* refreshed({ app, linkId }: Run, access: Access) {
    const { runMutation } = yield* MutationRunner;
    const issued = yield* refreshAccess(app, access.refreshToken).pipe(
        Effect.catchTags({
            MercadoPagoError: (error) =>
                error.reason === "invalidGrant"
                    ? runMutation(refs.internal.mercadopago.needReconnect, { grant: access.sealed, linkId })
                    : Effect.fail(error),
        })
    );
    if (issued === null) {
        return null;
    }
    // Saved before anything uses it: a refresh token works once, so a pair that is lost ends the link.
    const sealed = yield* runMutation(refs.internal.bankGrants.seal, { grant: encodeGrant(issued) });
    const expiresAt = (yield* Clock.currentTimeMillis) + issued.expiresInMs;
    const saved = yield* runMutation(refs.internal.mercadopago.saveGrant, {
        expiresAt,
        from: access.sealed,
        linkId,
        to: sealed,
    });
    return saved ? { ...issued, expiresAt, sealed } : null;
});

const currentAccess = Effect.fn("MercadoPago.currentAccess")(function* currentAccess(run: Run, access: Access) {
    const now = yield* Clock.currentTimeMillis;
    if (access.expiresAt - now > REFRESH_AHEAD_MS) {
        return access;
    }
    return yield* refreshed(run, access).pipe(
        Effect.catchTags({
            MercadoPagoError: (error) => (access.expiresAt > now ? Effect.succeed(access) : Effect.fail(error)),
        })
    );
});

const searchWith = Effect.fn("MercadoPago.searchWith")(function* searchWith(
    run: Run,
    access: Access,
    cursor: PaymentCursor,
    direction: Direction
) {
    const { runMutation } = yield* MutationRunner;
    const search = ({ accessToken }: Access) =>
        searchPayments(accessToken, { cursor, direction, ownerId: run.ownerId }).pipe(
            Effect.catchTags({
                MercadoPagoError: (error) =>
                    error.reason === "unauthorized" ? Effect.succeed(null) : Effect.fail(error),
            })
        );
    const page = yield* search(access);
    if (page !== null) {
        return { access, page };
    }
    const renewed = yield* refreshed(run, access);
    const retried = renewed === null ? null : yield* search(renewed);
    if (renewed !== null && retried === null) {
        yield* runMutation(refs.internal.mercadopago.needReconnect, { grant: renewed.sealed, linkId: run.linkId });
    }
    return renewed === null || retried === null ? null : { access: renewed, page: retried };
});

// The last part carries the cursor, so it only moves once the whole page is filed.
const filePage = Effect.fn("MercadoPago.filePage")(function* filePage(
    { lease, linkId }: Run,
    direction: Direction,
    movements: readonly Movement[],
    cursor: PaymentCursor
) {
    const { runMutation } = yield* MutationRunner;
    for (let start = 0; ; start += FILE_CHUNK) {
        const last = start + FILE_CHUNK >= movements.length;
        const filed = yield* runMutation(refs.internal.mercadopago.fileMovements, {
            cursor: last ? cursor : null,
            direction,
            lease,
            linkId,
            movements: movements.slice(start, start + FILE_CHUNK),
        });
        if (last || filed !== "filed") {
            return filed;
        }
    }
});

const syncPages = Effect.fn("MercadoPago.syncPages")(function* syncPages(
    run: Run,
    stored: Access,
    cursors: Readonly<Record<Direction, PaymentCursor>>
) {
    let access: Access | null = yield* currentAccess(run, stored);
    const stopAt = (yield* Clock.currentTimeMillis) + RUN_MS;
    // The last hour is only read again once both sides finished. Doing it for one while the other is still going, on
    // every run or retry, could use up each run and never end.
    const isNewPass = cursors.paid.caughtUp && cursors.received.caughtUp;
    const walked = isNewPass
        ? { paid: resumeFrom(cursors.paid), received: resumeFrom(cursors.received) }
        : { ...cursors };
    for (let pages = 0; ; pages += 1) {
        // The two sides take turns, or a busy one would spend every run and the other would never be read.
        const open = (["paid", "received"] as const).filter((side) => !walked[side].caughtUp);
        const direction = open[pages % open.length];
        if (direction === undefined) {
            return { kind: "done" as const };
        }
        if (access === null) {
            return { kind: "stopped" as const };
        }
        if (pages === PAGES_PER_SYNC || (yield* Clock.currentTimeMillis) > stopAt) {
            return { kind: "more" as const };
        }
        const found = yield* searchWith(run, access, walked[direction], direction);
        if (found === null) {
            return { kind: "stopped" as const };
        }
        ({ access } = found);
        const readable = found.page.payments.filter((payment) => payment !== null);
        if (readable.length < found.page.payments.length) {
            yield* Console.warn(
                `[mercadopago] skipped ${found.page.payments.length - readable.length} unreadable payments`
            );
        }
        walked[direction] = cursorAfter(walked[direction], found.page);
        const movements = readable.flatMap((payment) =>
            movementsOf(payment, { accountId: run.accountId, decimalsFor, direction })
        );
        const filed = yield* filePage(run, direction, movements, walked[direction]);
        if (filed !== "filed") {
            return { kind: filed };
        }
    }
});

const sync = FunctionImpl.make(
    spec,
    "sync",
    Effect.fn("MercadoPago.sync")(
        function* sync({ linkId }) {
            const app = yield* mercadoPagoConfig;
            if (Option.isNone(app)) {
                return null;
            }
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const claim = yield* runMutation(refs.internal.mercadopago.claimSync, { linkId });
            if (claim === null) {
                return null;
            }
            const { accountId, expiresAt, grant: sealed, lease, ownerId, paid, received } = claim;
            const grant = decodeGrant(yield* runQuery(refs.internal.bankGrants.open, { sealed }));
            if (Option.isNone(grant)) {
                yield* runMutation(refs.internal.mercadopago.needReconnect, { grant: sealed, linkId });
                return null;
            }
            const outcome = yield* syncPages(
                { accountId, app: app.value, lease, linkId, ownerId },
                { ...grant.value, expiresAt, sealed },
                { paid, received }
            ).pipe(
                Effect.catchTags({
                    MercadoPagoError: (error) =>
                        Console.warn(`[mercadopago] ${error.message}`).pipe(
                            Effect.as({ kind: "failed" as const, retryAfterMs: error.retryAfterMs ?? 0 })
                        ),
                })
            );
            yield* runMutation(refs.internal.mercadopago.finishSync, { lease, linkId, outcome });
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const dispatch = FunctionImpl.make(
    spec,
    "dispatch",
    Effect.fn("MercadoPago.dispatch")(function* dispatch() {
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const scheduler = yield* Scheduler;
        const now = yield* Clock.currentTimeMillis;
        const expired = yield* reader
            .table(mercadopagoSignInsTable)
            .index("by_expiresAt", (q) => q.lte("expiresAt", now))
            .take(SIGN_INS_PER_SWEEP);
        for (const { _id } of expired) {
            yield* writer.table(mercadopagoSignInsTable).delete(_id);
        }
        if (Option.isNone(yield* mercadoPagoConfig)) {
            return null;
        }
        // Links that wait for a new sign-in have no dueAt, which sorts before every number.
        const due = yield* reader
            .table(mercadopagoLinksTable)
            .index("by_dueAt", (q) => q.gt("dueAt", 0).lte("dueAt", now))
            .take(DISPATCH_BATCH);
        for (const [index, { _id }] of due.entries()) {
            yield* writer.table(mercadopagoLinksTable).patch(_id, { dueAt: now + SYNC_EVERY_MS });
            yield* scheduler.runAfter(Duration.millis(index * DISPATCH_GAP_MS), refs.internal.mercadopago.sync, {
                linkId: _id,
            });
        }
        if (due.length === DISPATCH_BATCH) {
            yield* scheduler.runAfter(
                Duration.millis(DISPATCH_BATCH * DISPATCH_GAP_MS),
                refs.internal.mercadopago.dispatch,
                {}
            );
        }
        return null;
    }, Effect.orDie)
);

const lapsed = FunctionImpl.make(
    spec,
    "lapsed",
    Effect.fn("MercadoPago.lapsed")(function* lapsed({ cursor }: { readonly cursor: Cursor.Cursor | null }) {
        const ctx = yield* QueryCtx;
        const page = yield* (yield* DatabaseReader)
            .table(mercadopagoLinksTable)
            .index("by_creation_time")
            .paginate({ cursor, numItems: LAPSED_SCAN });
        const links = [];
        for (const { _id, userId } of page.page) {
            if (!(yield* isPro(ctx, userId))) {
                links.push({ linkId: _id, userId });
            }
        }
        return { cursor: page.isDone ? null : page.continueCursor, links };
    }, Effect.orDie)
);

const dropLapsed = FunctionImpl.make(
    spec,
    "dropLapsed",
    Effect.fn("MercadoPago.dropLapsed")(function* dropLapsed({ linkId }) {
        const link = yield* getById((yield* DatabaseReader).table(mercadopagoLinksTable).get(linkId));
        if (link !== null && !(yield* isPro(yield* MutationCtx, link.userId))) {
            yield* dropLink(link);
        }
        return null;
    }, Effect.orDie)
);

const sweep = FunctionImpl.make(
    spec,
    "sweep",
    Effect.fn("MercadoPago.sweep")(
        function* sweep({ cursor }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const { cursor: next, links } = yield* runQuery(refs.internal.mercadopago.lapsed, { cursor });
            // Queue the next page first: one that fails halfway must not strand the rest.
            if (next !== null) {
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.mercadopago.sweep, { cursor: next });
            }
            for (const { linkId, userId } of links) {
                // A renewal the mirror has not heard of must not cost a link.
                if (yield* refreshMirror(userId)) {
                    yield* runMutation(refs.internal.mercadopago.dropLapsed, { linkId });
                }
            }
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(
        Layer.mergeAll(
            state,
            startLink,
            finishLink,
            disconnect,
            saveSignIn,
            startedOn,
            takeSignIn,
            saveLink,
            claimSync,
            saveGrant,
            needReconnect,
            fileMovements,
            finishSync,
            sync,
            dispatch,
            lapsed,
            dropLapsed,
            sweep
        )
    ),
    GroupImpl.finalize
);
