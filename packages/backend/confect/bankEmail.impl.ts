import type { WorkId } from "@convex-dev/workpool";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { internal } from "../convex/_generated/api";
import type { QueryCtx as ConvexQueryCtx } from "../convex/_generated/server";
import type { BankEmailAddressesDoc, BankEmailMessagesDoc } from "./_generated/docs";
import type { Id } from "./_generated/id";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx, Scheduler } from "./_generated/services";
import bankEmailAddressesTable from "./_generated/tables/bankEmailAddresses";
import bankEmailMessagesTable from "./_generated/tables/bankEmailMessages";
import bankEmailRawTable from "./_generated/tables/bankEmailRaw";
import bankEmailRemovalsTable from "./_generated/tables/bankEmailRemovals";
import bankEmailSendersTable from "./_generated/tables/bankEmailSenders";
import { limiter, pool, settled, work } from "./bankEmail";
import spec, { MAX_RECENT, MAX_SENDERS } from "./bankEmail.spec";
import { addressPool, queueRemoval, registerAddress, releaseCode, removeAddress } from "./bankEmailAddress";
import { hasAiConsent } from "./lib/aiGate";
import { requireUserId } from "./lib/auth";
import { authUserById, liveAuthUser } from "./lib/authUser";
import { domainOf, knownBank } from "./lib/bankEmailSender";
import { addressFor, randomCode } from "./lib/bankEmailWire";
import { bankEmailConfig } from "./lib/config";
import { dieAsConvexError } from "./lib/convexError";
import { refsTo } from "./lib/refsTo";
import { refuseWhileDeleting } from "./lib/syncGuards";
import { isPro } from "./revenuecat";

const refs = refsTo({ bankEmail: spec });

// The promise is 24 hours, and a scheduled job can start late.
const RAW_TTL_MS = 23 * 60 * 60 * 1000;
const FORWARDING_TTL_MS = 60 * 60 * 1000;
const OVER_LIMIT_NOTE_MS = 60 * 60 * 1000;
/** Senders waiting for an answer, and emails kept for them. */
const MAX_WAITING = 20;
const FORGET_BATCH = 200;
const EVERYONE = "all";
/** How long a user watches an address being made before the app says it could not. */
const REGISTER_DEADLINE_MS = 30_000;
/** Rules in use when we want to hear about it, well before the provider's limit. */
const RULES_WARNING = 150;
/** Longer than a job's four attempts. One still running after this was lost, and `advance` starts the one behind it. */
const JOB_LOST_MS = 60 * 60 * 1000;

const refusals = { AccountDeleting: dieAsConvexError, Unauthenticated: dieAsConvexError } as const;

type AuthUser = NonNullable<Awaited<ReturnType<typeof authUserById>>>;

const verifiedEmail = (user: AuthUser) => (user.emailVerified ? user.email.toLowerCase() : null);

/** The domain this user's address is on, or null while the feature is not open to them. */
const openDomain = Effect.fn("BankEmail.openDomain")(function* openDomain(user: AuthUser) {
    const { accounts, domain, secret, workerUrl } = yield* Effect.orDie(bankEmailConfig);
    const email = verifiedEmail(user);
    const listed = accounts.includes(EVERYONE) || (email !== null && accounts.includes(email));
    return listed && Option.isSome(secret) && Option.isSome(workerUrl) ? Option.getOrNull(domain) : null;
});

const addressOfUser = Effect.fn("BankEmail.addressOfUser")(function* addressOfUser(userId: string) {
    return yield* (yield* DatabaseReader)
        .table(bankEmailAddressesTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .first();
});

const messageById = Effect.fn("BankEmail.messageById")(function* messageById(messageId: Id<"bankEmailMessages">) {
    return yield* (yield* DatabaseReader)
        .table(bankEmailMessagesTable)
        .get(messageId)
        .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
});

const pauseReason = Effect.fn("BankEmail.pauseReason")(function* pauseReason(
    ctx: ConvexQueryCtx,
    row: BankEmailAddressesDoc
) {
    if (!(yield* isPro(ctx, row.userId))) {
        return "proEnded" as const;
    }
    if (!hasAiConsent(row)) {
        return "consent" as const;
    }
    return row.pausedAt === undefined ? null : ("user" as const);
});

/** The account when its emails may be read right now, or null. */
const readableUser = Effect.fn("BankEmail.readableUser")(function* readableUser(ctx: ConvexQueryCtx, userId: string) {
    const user = yield* Effect.promise(() => liveAuthUser(ctx, userId));
    const row = yield* addressOfUser(userId);
    if (user === null || Option.isNone(row) || (yield* openDomain(user)) === null) {
        return null;
    }
    return (yield* pauseReason(ctx, row.value)) === null ? user : null;
});

const dropRaw = Effect.fn("BankEmail.dropRaw")(function* dropRaw(messageId: Id<"bankEmailMessages">) {
    const raw = yield* (yield* DatabaseReader)
        .table(bankEmailRawTable)
        .index("by_messageId", (q) => q.eq("messageId", messageId))
        .first();
    if (Option.isSome(raw)) {
        yield* (yield* DatabaseWriter).table(bankEmailRawTable).delete(raw.value._id);
    }
});

// Each raw email goes in a transaction of its own: together they can pass what one may read.
const closeMessages = Effect.fn("BankEmail.closeMessages")(function* closeMessages(
    messages: readonly BankEmailMessagesDoc[],
    status: "blocked" | "dropped"
) {
    const writer = yield* DatabaseWriter;
    const scheduler = yield* Scheduler;
    for (const { _id } of messages) {
        yield* writer.table(bankEmailMessagesTable).patch(_id, { status });
        yield* scheduler.runAfter(Duration.zero, refs.internal.bankEmail.expire, { messageId: _id });
    }
});

const openMessages = Effect.fn("BankEmail.openMessages")(function* openMessages(userId: string, sender?: string) {
    const reader = yield* DatabaseReader;
    const groups = yield* Effect.all(
        (["queued", "waiting"] as const).map((status) =>
            reader
                .table(bankEmailMessagesTable)
                .index("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", status))
                .collect()
        )
    );
    return groups.flat().filter((message) => sender === undefined || message.sender === sender);
});

const noteOverLimit = Effect.fn("BankEmail.noteOverLimit")(function* noteOverLimit(
    row: BankEmailAddressesDoc,
    now: number
) {
    // A flood should not cost a write per email.
    if (row.overLimitAt === undefined || now - row.overLimitAt >= OVER_LIMIT_NOTE_MS) {
        yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).patch(row._id, { overLimitAt: now });
    }
});

const takeRead = Effect.fn("BankEmail.takeRead")(function* takeRead(userId: string) {
    const ctx = yield* MutationCtx;
    const own = yield* Effect.promise(() => limiter.limit(ctx, "bankEmailRead", { key: userId }));
    return own.ok && (yield* Effect.promise(() => limiter.limit(ctx, "bankEmailReadGlobal"))).ok;
});

const queueWork = Effect.fn("BankEmail.queueWork")(function* queueWork(messageId: Id<"bankEmailMessages">) {
    const ctx = yield* MutationCtx;
    yield* Effect.promise((): Promise<WorkId> =>
        pool.enqueueAction(
            ctx,
            internal.bankEmail.work,
            { messageId },
            { context: { messageId }, onComplete: internal.bankEmail.settled, onCompleteExcludeKinds: ["success"] }
        )
    );
});

/** Reads a user's emails one by one, oldest first, because filing pairs each with what came before it. */
const startNext = Effect.fn("BankEmail.startNext")(function* startNext(userId: string) {
    const queued = yield* (yield* DatabaseReader)
        .table(bankEmailMessagesTable)
        .index("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", "queued"))
        .collect();
    const now = yield* Clock.currentTimeMillis;
    const next = queued.find(({ startedAt }) => startedAt === undefined);
    if (
        next === undefined ||
        queued.some(({ startedAt }) => startedAt !== undefined && now - startedAt < JOB_LOST_MS)
    ) {
        return;
    }
    yield* (yield* DatabaseWriter).table(bankEmailMessagesTable).patch(next._id, { startedAt: now });
    yield* queueWork(next._id);
    yield* (yield* Scheduler).runAfter(Duration.millis(JOB_LOST_MS), refs.internal.bankEmail.advance, { userId });
});

/** Asks the provider for an address. The answer lands in the row, where `setup` shows it. */
const startRegistration = Effect.fn("BankEmail.startRegistration")(function* startRegistration(
    addressId: Id<"bankEmailAddresses">,
    code: string
) {
    const ctx = yield* MutationCtx;
    yield* Effect.promise((): Promise<WorkId> =>
        addressPool.enqueueAction(ctx, internal.bankEmail.registerAddress, { addressId, code })
    );
    yield* (yield* Scheduler).runAfter(Duration.millis(REGISTER_DEADLINE_MS), refs.internal.bankEmail.markLate, {
        addressId,
        code,
    });
});

const mayRegister = Effect.fn("BankEmail.mayRegister")(function* mayRegister(userId: string) {
    const ctx = yield* MutationCtx;
    return (yield* Effect.promise(() => limiter.limit(ctx, "bankEmailAddress", { key: userId }))).ok;
});

const setup = FunctionImpl.make(
    spec,
    "setup",
    Effect.fn("BankEmail.setup")(
        function* setup() {
            const ctx = yield* QueryCtx;
            const userId = yield* requireUserId(ctx);
            const user = yield* Effect.promise(() => authUserById(ctx, userId));
            const domain = user === null ? null : yield* openDomain(user);
            if (domain === null) {
                return { kind: "unavailable" as const };
            }
            const row = Option.getOrNull(yield* addressOfUser(userId));
            if (row?.readyAt === undefined) {
                if (!(yield* isPro(ctx, userId))) {
                    return { kind: "notPro" as const };
                }
                return { kind: row === null ? ("off" as const) : (row.problem ?? ("creating" as const)) };
            }
            return {
                address: addressFor(row.code, domain),
                createdAt: row.createdAt,
                firstEmailAt: row.firstEmailAt ?? null,
                forwarding: row.forwarding ?? null,
                forwardingAt: row.forwardingAt ?? null,
                kind: "on" as const,
                overLimitAt: row.overLimitAt ?? null,
                paused: yield* pauseReason(ctx, row),
            };
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const recent = FunctionImpl.make(
    spec,
    "recent",
    Effect.fn("BankEmail.recent")(
        function* recent() {
            const userId = yield* requireUserId(yield* QueryCtx);
            const rows = yield* (yield* DatabaseReader)
                .table(bankEmailMessagesTable)
                .index("by_userId", (q) => q.eq("userId", userId), "desc")
                .take(MAX_RECENT);
            return rows.map(({ _id, entryId, receivedAt, sender, status }) => ({
                entryId: entryId ?? null,
                id: _id,
                receivedAt,
                sender,
                status,
            }));
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const senders = FunctionImpl.make(
    spec,
    "senders",
    Effect.fn("BankEmail.senders")(
        function* senders() {
            const userId = yield* requireUserId(yield* QueryCtx);
            const rows = yield* (yield* DatabaseReader)
                .table(bankEmailSendersTable)
                .index("by_userId_and_status", (q) => q.eq("userId", userId), "desc")
                .take(MAX_SENDERS);
            return rows.map(({ _id, firstSeenAt, sender, status }) => ({ firstSeenAt, id: _id, sender, status }));
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

/** The caller, once this feature is open to them and they have Pro. Otherwise the reason it is not. */
const entitledCaller = Effect.fn("BankEmail.entitledCaller")(function* entitledCaller() {
    const ctx = yield* MutationCtx;
    const userId = yield* requireUserId(ctx);
    yield* refuseWhileDeleting(userId);
    const user = yield* Effect.promise(() => authUserById(ctx, userId));
    if (user === null || (yield* openDomain(user)) === null) {
        return { refusal: "unavailable" as const };
    }
    return (yield* isPro(ctx, userId)) ? { refusal: null, userId } : { refusal: "notPro" as const };
});

const newCode = Effect.fn("BankEmail.newCode")(function* newCode() {
    const reader = yield* DatabaseReader;
    for (;;) {
        const code = randomCode();
        const taken = yield* reader
            .table(bankEmailAddressesTable)
            .index("by_code", (q) => q.eq("code", code))
            .first();
        if (Option.isNone(taken)) {
            return code;
        }
    }
});

const turnOn = FunctionImpl.make(
    spec,
    "turnOn",
    Effect.fn("BankEmail.turnOn")(
        function* turnOn({ aiConsent: given }) {
            const caller = yield* entitledCaller();
            if (caller.refusal !== null) {
                return { kind: caller.refusal };
            }
            const existing = Option.getOrNull(yield* addressOfUser(caller.userId));
            // Trying again or resuming needs no new permission while the one given still stands.
            const aiConsent = given ?? existing?.aiConsent;
            if (aiConsent === undefined || !hasAiConsent({ aiConsent })) {
                return { kind: "needsConsent" as const };
            }
            const table = (yield* DatabaseWriter).table(bankEmailAddressesTable);
            if (existing !== null && (existing.readyAt !== undefined || existing.problem === undefined)) {
                yield* table.patch(existing._id, { aiConsent, pausedAt: undefined });
                return { kind: existing.readyAt === undefined ? ("creating" as const) : ("on" as const) };
            }
            if (!(yield* mayRegister(caller.userId))) {
                return { kind: "tooMany" as const };
            }
            if (existing !== null) {
                // The same code, whose rule may exist by now although we never heard.
                yield* table.patch(existing._id, { aiConsent, pausedAt: undefined, problem: undefined });
                yield* startRegistration(existing._id, existing.code);
                return { kind: "creating" as const };
            }
            const code = yield* newCode();
            const createdAt = yield* Clock.currentTimeMillis;
            const addressId = yield* table.insert({ aiConsent, code, createdAt, userId: caller.userId });
            yield* startRegistration(addressId, code);
            return { kind: "creating" as const };
        },
        Effect.catchTags(refusals),
        Effect.orDie
    )
);

const replaceAddress = FunctionImpl.make(
    spec,
    "replaceAddress",
    Effect.fn("BankEmail.replaceAddress")(
        function* replaceAddress() {
            const caller = yield* entitledCaller();
            if (caller.refusal !== null) {
                return { kind: caller.refusal };
            }
            const existing = yield* addressOfUser(caller.userId);
            if (Option.isNone(existing)) {
                return { kind: "off" as const };
            }
            if (!(yield* mayRegister(caller.userId))) {
                return { kind: "tooMany" as const };
            }
            // First, so that its rule is free for the new one.
            yield* releaseCode(yield* MutationCtx, existing.value.code);
            const code = yield* newCode();
            yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).patch(existing.value._id, {
                code,
                createdAt: yield* Clock.currentTimeMillis,
                firstEmailAt: undefined,
                forwarding: undefined,
                forwardingAt: undefined,
                overLimitAt: undefined,
                problem: undefined,
                readyAt: undefined,
            });
            yield* startRegistration(existing.value._id, code);
            return { kind: "creating" as const };
        },
        Effect.catchTags(refusals),
        Effect.orDie
    )
);

const setPaused = FunctionImpl.make(
    spec,
    "setPaused",
    Effect.fn("BankEmail.setPaused")(
        function* setPaused({ paused }) {
            const userId = yield* requireUserId(yield* MutationCtx);
            yield* refuseWhileDeleting(userId);
            const row = yield* addressOfUser(userId);
            if (Option.isNone(row)) {
                return { kind: "off" as const };
            }
            const pausedAt = paused ? yield* Clock.currentTimeMillis : undefined;
            yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).patch(row.value._id, { pausedAt });
            if (paused) {
                yield* closeMessages(yield* openMessages(userId), "dropped");
            }
            return { kind: "saved" as const };
        },
        Effect.catchTags(refusals),
        Effect.orDie
    )
);

const withdrawConsent = FunctionImpl.make(
    spec,
    "withdrawConsent",
    Effect.fn("BankEmail.withdrawConsent")(
        function* withdrawConsent() {
            const userId = yield* requireUserId(yield* MutationCtx);
            yield* refuseWhileDeleting(userId);
            const row = yield* addressOfUser(userId);
            if (Option.isNone(row)) {
                return { kind: "off" as const };
            }
            yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).patch(row.value._id, { aiConsent: 0 });
            yield* closeMessages(yield* openMessages(userId), "dropped");
            return { kind: "saved" as const };
        },
        Effect.catchTags(refusals),
        Effect.orDie
    )
);

const turnOff = FunctionImpl.make(
    spec,
    "turnOff",
    Effect.fn("BankEmail.turnOff")(
        function* turnOff({ forget: forgetAll }) {
            const userId = yield* requireUserId(yield* MutationCtx);
            yield* refuseWhileDeleting(userId);
            const row = yield* addressOfUser(userId);
            if (Option.isSome(row)) {
                yield* releaseCode(yield* MutationCtx, row.value.code);
                yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).delete(row.value._id);
            }
            yield* closeMessages(yield* openMessages(userId), "dropped");
            if (forgetAll) {
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.bankEmail.forget, {
                    before: yield* Clock.currentTimeMillis,
                    userId,
                });
            }
            return null;
        },
        Effect.catchTags(refusals),
        Effect.orDie
    )
);

const decideSender = FunctionImpl.make(
    spec,
    "decideSender",
    Effect.fn("BankEmail.decideSender")(
        function* decideSender({ decision, senderId }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            yield* refuseWhileDeleting(userId);
            const row = yield* (yield* DatabaseReader)
                .table(bankEmailSendersTable)
                .get(senderId)
                .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
            if (row?.userId !== userId) {
                return { kind: "notFound" as const };
            }
            const writer = yield* DatabaseWriter;
            const messages = yield* openMessages(userId, row.sender);
            if (decision === "block") {
                yield* writer.table(bankEmailSendersTable).patch(senderId, { status: "blocked" });
                yield* closeMessages(messages, "blocked");
                return { kind: "saved" as const };
            }
            yield* writer.table(bankEmailSendersTable).patch(senderId, { status: "allowed" });
            const address = yield* addressOfUser(userId);
            if (Option.isNone(address) || (yield* readableUser(ctx, userId)) === null) {
                return { kind: "saved" as const };
            }
            for (const { _id, status } of messages) {
                if (status !== "waiting") {
                    continue;
                }
                if (!(yield* takeRead(userId))) {
                    yield* noteOverLimit(address.value, yield* Clock.currentTimeMillis);
                    break;
                }
                yield* writer.table(bankEmailMessagesTable).patch(_id, { status: "queued" });
            }
            yield* startNext(userId);
            return { kind: "saved" as const };
        },
        Effect.catchTags(refusals),
        Effect.orDie
    )
);

const accept = FunctionImpl.make(
    spec,
    "accept",
    Effect.fn("BankEmail.accept")(function* accept({ code, forwarding, key, raw, sender }) {
        const ctx = yield* MutationCtx;
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const found = yield* reader
            .table(bankEmailAddressesTable)
            .index("by_code", (q) => q.eq("code", code))
            .first();
        if (Option.isNone(found)) {
            return "unknown" as const;
        }
        const row = found.value;
        const { userId } = row;
        const user = yield* Effect.promise(() => liveAuthUser(ctx, userId));
        if (user === null) {
            return "unknown" as const;
        }
        if ((yield* openDomain(user)) === null || (yield* pauseReason(ctx, row)) !== null) {
            return "accepted" as const;
        }
        const seen = yield* reader
            .table(bankEmailMessagesTable)
            .index("by_userId_and_key", (q) => q.eq("userId", userId).eq("key", key))
            .first();
        if (Option.isSome(seen)) {
            return "accepted" as const;
        }

        const verified = raw !== undefined && sender !== null;
        const listed = verified
            ? Option.getOrNull(
                  yield* reader
                      .table(bankEmailSendersTable)
                      .index("by_userId", (q) => q.eq("userId", userId).eq("sender", sender))
                      .first()
              )
            : null;
        if (listed?.status === "blocked") {
            return "accepted" as const;
        }
        const readable =
            verified && (sender === verifiedEmail(user) || knownBank(sender) !== null || listed?.status === "allowed");

        const now = yield* Clock.currentTimeMillis;
        const own = yield* Effect.promise(() =>
            limiter.limit(ctx, readable || forwarding !== undefined ? "bankEmailKnown" : "bankEmailOther", {
                key: userId,
            })
        );
        if (!own.ok) {
            yield* noteOverLimit(row, now);
            return "accepted" as const;
        }
        if (!(yield* Effect.promise(() => limiter.limit(ctx, "bankEmailGlobal"))).ok) {
            return "busy" as const;
        }

        if (forwarding !== undefined) {
            const expiresAt = now + FORWARDING_TTL_MS;
            yield* writer
                .table(bankEmailAddressesTable)
                .patch(row._id, { forwarding: { ...forwarding, expiresAt }, forwardingAt: now });
            yield* (yield* Scheduler).runAfter(
                Duration.millis(FORWARDING_TTL_MS),
                refs.internal.bankEmail.expireForwarding,
                { addressId: row._id, expiresAt }
            );
            return "accepted" as const;
        }

        const record = (status: BankEmailMessagesDoc["status"]) =>
            writer.table(bankEmailMessagesTable).insert({ key, receivedAt: now, sender, status, userId });
        if (!verified) {
            yield* record("unverified");
            return "accepted" as const;
        }
        if (row.firstEmailAt === undefined) {
            yield* writer.table(bankEmailAddressesTable).patch(row._id, { firstEmailAt: now });
        }
        if (readable) {
            if (!(yield* takeRead(userId))) {
                yield* noteOverLimit(row, now);
                yield* record("overLimit");
                return "accepted" as const;
            }
        } else {
            const [waitingSenders, waitingEmails] = yield* Effect.all([
                reader
                    .table(bankEmailSendersTable)
                    .index("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", "waiting"))
                    .take(MAX_WAITING),
                reader
                    .table(bankEmailMessagesTable)
                    .index("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", "waiting"))
                    .take(MAX_WAITING),
            ]);
            if (listed === null && waitingSenders.length < MAX_WAITING) {
                yield* writer
                    .table(bankEmailSendersTable)
                    .insert({ firstSeenAt: now, sender, status: "waiting", userId });
            }
            if (waitingEmails.length >= MAX_WAITING || (listed === null && waitingSenders.length >= MAX_WAITING)) {
                yield* noteOverLimit(row, now);
                yield* record("overLimit");
                return "accepted" as const;
            }
        }
        const messageId = yield* record(readable ? "queued" : "waiting");
        yield* writer.table(bankEmailRawTable).insert({ messageId, raw, userId });
        yield* (yield* Scheduler).runAfter(Duration.millis(RAW_TTL_MS), refs.internal.bankEmail.expire, { messageId });
        if (readable) {
            yield* startNext(userId);
        }
        return "accepted" as const;
    }, Effect.orDie)
);

const queuedFor = Effect.fn("BankEmail.queuedFor")(function* queuedFor(
    ctx: ConvexQueryCtx,
    messageId: Id<"bankEmailMessages">
) {
    const message = yield* messageById(messageId);
    if (message?.status !== "queued" || message.sender === null) {
        return null;
    }
    const user = yield* readableUser(ctx, message.userId);
    return user === null ? null : { ...message, sender: message.sender, user };
});

const job = FunctionImpl.make(
    spec,
    "job",
    Effect.fn("BankEmail.job")(function* job({ messageId }) {
        const message = yield* queuedFor(yield* QueryCtx, messageId);
        const stored = yield* (yield* DatabaseReader)
            .table(bankEmailRawTable)
            .index("by_messageId", (q) => q.eq("messageId", messageId))
            .first();
        if (message === null || Option.isNone(stored)) {
            return null;
        }
        const { key, receivedAt, sender, user, userId } = message;
        const bank = sender === verifiedEmail(user) ? null : (knownBank(sender) ?? domainOf(sender));
        return { bank, key, raw: stored.value.raw, receivedAt, userId };
    }, Effect.orDie)
);

const stillWanted = FunctionImpl.make(
    spec,
    "stillWanted",
    Effect.fn("BankEmail.stillWanted")(function* stillWanted({ messageId }) {
        return (yield* queuedFor(yield* QueryCtx, messageId)) !== null;
    }, Effect.orDie)
);

const finish = FunctionImpl.make(
    spec,
    "finish",
    Effect.fn("BankEmail.finish")(function* finish({ entryId, messageId, status }) {
        const message = yield* messageById(messageId);
        if (message?.status === "waiting") {
            return null;
        }
        yield* dropRaw(messageId);
        if (message?.status === "queued") {
            yield* (yield* DatabaseWriter)
                .table(bankEmailMessagesTable)
                .patch(messageId, entryId === null ? { status } : { entryId, status });
        }
        if (message !== null) {
            yield* startNext(message.userId);
        }
        return null;
    }, Effect.orDie)
);

const expire = FunctionImpl.make(
    spec,
    "expire",
    Effect.fn("BankEmail.expire")(function* expire({ messageId }) {
        yield* dropRaw(messageId);
        const message = yield* messageById(messageId);
        if (message?.status === "queued" || message?.status === "waiting") {
            yield* (yield* DatabaseWriter)
                .table(bankEmailMessagesTable)
                .patch(messageId, { status: message.status === "queued" ? "failed" : "expired" });
            // Apart, so that nothing that goes wrong with the next email can undo this deletion.
            yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.bankEmail.advance, {
                userId: message.userId,
            });
        }
        return null;
    }, Effect.orDie)
);

const advance = FunctionImpl.make(
    spec,
    "advance",
    Effect.fn("BankEmail.advance")(function* advance({ userId }) {
        yield* startNext(userId);
        return null;
    }, Effect.orDie)
);

const expireForwarding = FunctionImpl.make(
    spec,
    "expireForwarding",
    Effect.fn("BankEmail.expireForwarding")(function* expireForwarding({ addressId, expiresAt }) {
        const row = yield* (yield* DatabaseReader)
            .table(bankEmailAddressesTable)
            .get(addressId)
            .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
        // A newer confirmation has a job of its own.
        if (row?.forwarding?.expiresAt === expiresAt) {
            yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).patch(addressId, { forwarding: undefined });
        }
        return null;
    }, Effect.orDie)
);

const forget = FunctionImpl.make(
    spec,
    "forget",
    Effect.fn("BankEmail.forget")(function* forget({ before, userId }) {
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const [messages, known] = yield* Effect.all([
            reader
                .table(bankEmailMessagesTable)
                .index("by_userId", (q) => q.eq("userId", userId).lte("receivedAt", before))
                .take(FORGET_BATCH),
            reader
                .table(bankEmailSendersTable)
                .index("by_userId", (q) => q.eq("userId", userId))
                .take(FORGET_BATCH),
        ]);
        const past = known.filter(({ firstSeenAt }) => firstSeenAt <= before);
        for (const { _id } of messages) {
            yield* writer.table(bankEmailMessagesTable).delete(_id);
        }
        for (const { _id } of past) {
            yield* writer.table(bankEmailSendersTable).delete(_id);
        }
        if (messages.length === FORGET_BATCH || past.length === FORGET_BATCH) {
            yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.bankEmail.forget, { before, userId });
        }
        return null;
    }, Effect.orDie)
);

const addressById = Effect.fn("BankEmail.addressById")(function* addressById(
    addressId: Id<"bankEmailAddresses">,
    code: string
) {
    const row = yield* (yield* DatabaseReader)
        .table(bankEmailAddressesTable)
        .get(addressId)
        .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
    return row?.code === code ? row : null;
});

const wantsAddress = FunctionImpl.make(
    spec,
    "wantsAddress",
    Effect.fn("BankEmail.wantsAddress")(function* wantsAddress({ addressId, code }) {
        const row = yield* addressById(addressId, code);
        return row !== null && row.readyAt === undefined;
    }, Effect.orDie)
);

const registered = FunctionImpl.make(
    spec,
    "registered",
    Effect.fn("BankEmail.registered")(function* registered({ addressId, code, result }) {
        if (result.used >= RULES_WARNING) {
            yield* Effect.logError(`[bank email] ${result.used} of ${result.limit} email rules in use`);
        }
        const row = yield* addressById(addressId, code);
        if (row === null) {
            // Given up while the provider was making it, so its removal may have run too early to find it.
            if (result.kind === "ready") {
                yield* releaseCode(yield* MutationCtx, code);
            }
            return null;
        }
        yield* (yield* DatabaseWriter)
            .table(bankEmailAddressesTable)
            .patch(
                addressId,
                result.kind === "full"
                    ? { problem: "full" }
                    : { problem: undefined, readyAt: yield* Clock.currentTimeMillis }
            );
        return null;
    }, Effect.orDie)
);

const markLate = FunctionImpl.make(
    spec,
    "markLate",
    Effect.fn("BankEmail.markLate")(function* markLate({ addressId, code }) {
        const row = yield* addressById(addressId, code);
        if (row !== null && row.readyAt === undefined && row.problem === undefined) {
            yield* (yield* DatabaseWriter).table(bankEmailAddressesTable).patch(addressId, { problem: "late" });
        }
        return null;
    }, Effect.orDie)
);

const removalById = Effect.fn("BankEmail.removalById")(function* removalById(removalId: Id<"bankEmailRemovals">) {
    return yield* (yield* DatabaseReader)
        .table(bankEmailRemovalsTable)
        .get(removalId)
        .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
});

const retryRemoval = FunctionImpl.make(
    spec,
    "retryRemoval",
    Effect.fn("BankEmail.retryRemoval")(function* retryRemoval({ removalId }) {
        const row = yield* removalById(removalId);
        if (row !== null) {
            yield* Effect.logError("[bank email] an email rule could not be deleted in the last hour");
            yield* queueRemoval(yield* MutationCtx, removalId);
        }
        return null;
    }, Effect.orDie)
);

const removalCode = FunctionImpl.make(
    spec,
    "removalCode",
    Effect.fn("BankEmail.removalCode")(function* removalCode({ removalId }) {
        return (yield* removalById(removalId))?.code ?? null;
    }, Effect.orDie)
);

const removed = FunctionImpl.make(
    spec,
    "removed",
    Effect.fn("BankEmail.removed")(function* removed({ removalId }) {
        if ((yield* removalById(removalId)) !== null) {
            yield* (yield* DatabaseWriter).table(bankEmailRemovalsTable).delete(removalId);
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide([setup, recent, senders]),
    Layer.provide([turnOn, replaceAddress, setPaused, withdrawConsent, turnOff, decideSender]),
    Layer.provide([accept, job, stillWanted, finish, expire, advance, expireForwarding, forget]),
    Layer.provide([wantsAddress, registered, markLate, retryRemoval, removalCode, removed]),
    Layer.provide(FunctionImpl.make(spec, "registerAddress", registerAddress)),
    Layer.provide(FunctionImpl.make(spec, "removeAddress", removeAddress)),
    Layer.provide(FunctionImpl.make(spec, "work", work)),
    Layer.provide(FunctionImpl.make(spec, "settled", settled)),
    GroupImpl.finalize
);
