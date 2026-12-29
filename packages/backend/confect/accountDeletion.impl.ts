import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as HttpClient from "effect/http/HttpClient";
import type { HttpClientError } from "effect/http/HttpClientError";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    ActionCtx,
    ActionRunner,
    Auth,
    DatabaseReader,
    DatabaseWriter,
    MutationCtx,
    MutationRunner,
    QueryCtx,
    QueryRunner,
    Scheduler,
} from "./_generated/services";
import accountDeletionJobsTable from "./_generated/tables/accountDeletionJobs";
import {
    ABANDONED_GRACE_MS,
    AUTH_DELETE_PAGE,
    CLEANUP_BATCH,
    consumeGoogleLocalReceipt,
    DELETE_JOB_TTL_MS,
    DELETION_JOBS_PER_USER,
    DeletionRefused,
    FINISH_BATCH,
    DeletionUnconfigured,
    forgetUsage,
    publicPhase,
    publicStatus,
    randomSecret,
    UPSTREAM_ERASE_SECRETS,
} from "./accountDeletion";
import type { DeletionJob } from "./accountDeletion";
import spec from "./accountDeletion.spec";
import { forgetBankUser } from "./banking";
import bankingSpec from "./banking.spec";
import { deleteCaptureKeys, purgeUserBatch } from "./lib/account";
import { Unauthenticated } from "./lib/auth";
import { authUserById, deletionStarted, isDeleting, liveAuthUser, sessionUserIgnoringDeletion } from "./lib/authUser";
import { tryOpenGrant } from "./lib/bankGrant";
import { appleRevokeClients, decryptStoredToken, onCreate } from "./lib/betterAuth";
import { appleConfig, convexSiteUrl } from "./lib/config";
import { dieAsConvexError } from "./lib/convexError";
import { outboundHttp } from "./lib/http";
import { captureBackendAlert, erasePostHogPerson, postHogEraseTargets } from "./lib/posthog";
import { revokeAppleToken, revokeGoogleToken } from "./lib/providerLifecycle";
import type { AppleLifecycleError, GoogleLifecycleError } from "./lib/providerLifecycle";
import { refsTo } from "./lib/refsTo";
import { sha256Hex } from "./lib/sha256Hex";
import { NOTION_PROVIDER_ID } from "./notion";
import notionSpec from "./notion.spec";
import { eraseUpstreamCustomer, revenuecat } from "./revenuecat";
import { eraseStripeCustomer } from "./stripe";

const refs = refsTo({ accountDeletion: spec, banking: bankingSpec, notion: notionSpec });

const GOOGLE_PROVIDER_ID = "google";
const APPLE_PROVIDER_ID = "apple";

const refusedAsConvexError = Effect.catchTags({ DeletionRefused: dieAsConvexError });

/** The TTL gates starting the destruction, not finishing it: a device offline mid-purge must be able to finish. */
const requireUnexpiredDeletionJob = Effect.fn("AccountDeletion.requireUnexpiredDeletionJob")(
    function* requireUnexpiredDeletionJob(job: DeletionJob) {
        const at = yield* Clock.currentTimeMillis;
        if (job.phase === "prepared" && job.expiresAt <= at) {
            return yield* new DeletionRefused({ reason: "expired" });
        }
    }
);

const jobForSecret = Effect.fn("AccountDeletion.jobForSecret")(function* jobForSecret(secret: string) {
    const reader = yield* DatabaseReader;
    const secretHash = yield* sha256Hex(secret);
    return yield* reader
        .table(accountDeletionJobsTable)
        .get("by_secretHash", secretHash)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

const prepareJob = Effect.fn("AccountDeletion.prepareJob")(function* prepareJob(
    userId: string,
    tokenIdentifier: string | undefined,
    source: "self" | "guest"
) {
    const unset = yield* Effect.all(
        UPSTREAM_ERASE_SECRETS.map((name) => Config.option(Config.String(name)).pipe(Effect.map(Option.isNone)))
    );
    const missing = UPSTREAM_ERASE_SECRETS.filter((_name, index) => unset[index]);
    if (missing.length > 0) {
        return yield* new DeletionUnconfigured({ missing });
    }
    if (!(yield* Effect.isSuccess(postHogEraseTargets))) {
        return yield* new DeletionUnconfigured({
            missing: ["a valid POSTHOG_REGION and complete POSTHOG_LEGACY_* settings when migrating"],
        });
    }
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const open = yield* reader
        .table(accountDeletionJobsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .take(DELETION_JOBS_PER_USER);
    const started = source === "self" ? open.find(deletionStarted) : undefined;
    if (started) {
        const resumeSecret = randomSecret();
        yield* writer
            .table(accountDeletionJobsTable)
            .patch(started._id, { secretHash: yield* sha256Hex(resumeSecret) });
        yield* revokeAccess(userId);
        return { phase: started.phase, receiptChallenge: randomSecret(), resumeSecret };
    }
    if (open.length >= DELETION_JOBS_PER_USER) {
        return yield* new DeletionRefused({ reason: "tooManyOpen" });
    }
    const now = yield* Clock.currentTimeMillis;
    if (source === "guest" && open.some((job) => job.expiresAt > now)) {
        return yield* new DeletionRefused({ reason: "inProgress" });
    }
    // Guests can't call `prepare`, so this flow owns their jobs and keeps at most one.
    if (source === "guest" && open.length > 1) {
        return yield* new DeletionRefused({ reason: "tooManyOpen" });
    }
    const receiptChallenge = randomSecret();
    const resumeSecret = randomSecret();
    const credentials = {
        expiresAt: now + DELETE_JOB_TTL_MS,
        googleReceiptChallengeHash: yield* sha256Hex(receiptChallenge),
        secretHash: yield* sha256Hex(resumeSecret),
    };
    // Only the action held the secret. Once it expires, resume the same job with a fresh secret.
    const previous = source === "guest" ? open[0] : undefined;
    if (previous) {
        yield* writer.table(accountDeletionJobsTable).patch(previous._id, credentials);
        return { phase: previous.phase, receiptChallenge, resumeSecret };
    }
    yield* writer.table(accountDeletionJobsTable).insert({
        ...credentials,
        errorCode: null,
        googleReceiptDigest: null,
        phase: "prepared",
        provider: null,
        tokenIdentifier,
        userId,
    });
    return { phase: "prepared" as const, receiptChallenge, resumeSecret };
});

const isLive = FunctionImpl.make(
    spec,
    "isLive",
    Effect.fn("AccountDeletion.isLive")(function* isLive({ userId }) {
        const ctx = yield* QueryCtx;
        return (yield* Effect.promise(() => liveAuthUser(ctx, userId))) !== null;
    }, Effect.orDie)
);

// Before `purged` the job's own `eraseBilling` still runs, and an abandoned job can bring the account back.
const billingPassed = FunctionImpl.make(
    spec,
    "billingPassed",
    Effect.fn("AccountDeletion.billingPassed")(function* billingPassed({ userId }) {
        const ctx = yield* QueryCtx;
        const reader = yield* DatabaseReader;
        const jobs = yield* reader
            .table(accountDeletionJobsTable)
            .index("by_userId", (q) => q.eq("userId", userId))
            .take(DELETION_JOBS_PER_USER);
        if (jobs.some(({ phase }) => phase === "purged" || phase === "billingErased" || phase === "authDeleting")) {
            return true;
        }
        return (yield* Effect.promise(() => authUserById(ctx, userId))) === null;
    }, Effect.orDie)
);

const isDeletingQuery = FunctionImpl.make(
    spec,
    "isDeleting",
    Effect.fn("AccountDeletion.isDeleting")(function* checkDeletion({ userId }) {
        const ctx = yield* QueryCtx;
        return yield* Effect.promise(() => isDeleting(ctx, userId));
    })
);

const prepare = FunctionImpl.make(
    spec,
    "prepare",
    Effect.fn("AccountDeletion.prepare")(
        function* prepare() {
            const ctx = yield* MutationCtx;
            const auth = yield* Auth;
            const user = yield* Effect.promise(() => sessionUserIgnoringDeletion(ctx));
            if (!user || user.isAnonymous === true) {
                return yield* new Unauthenticated();
            }
            const identity = yield* auth.getUserIdentity.pipe(
                Effect.catchTags({ NoUserIdentityFoundError: () => Effect.succeed(null) })
            );
            const job = yield* prepareJob(user._id, identity?.tokenIdentifier, "self");
            // A recovering device learns from this whether the deletion it lost track of ever started.
            return {
                phase: publicPhase(job.phase),
                receiptChallenge: job.receiptChallenge,
                resumeSecret: job.resumeSecret,
            };
        },
        Effect.catchTags({
            DeletionRefused: dieAsConvexError,
            DeletionUnconfigured: dieAsConvexError,
            Unauthenticated: dieAsConvexError,
        }),
        Effect.orDie
    )
);

/** Credential, Notion and Google go with the account in `advance`; any other provider needs its own revocation step. */
const hasProviderToRevoke = Effect.fn("AccountDeletion.hasProviderToRevoke")(function* hasProviderToRevoke(
    userId: string
) {
    const ctx = yield* MutationCtx;
    const accounts = yield* Effect.promise(() =>
        ctx.runQuery(components.betterAuth.adapter.findMany, {
            model: "account",
            paginationOpts: { cursor: null, numItems: AUTH_DELETE_PAGE },
            where: [{ field: "userId", operator: "eq", value: userId }],
        })
    );
    return accounts.page.some(
        (account: { providerId: string }) =>
            account.providerId !== "credential" &&
            account.providerId !== NOTION_PROVIDER_ID &&
            account.providerId !== GOOGLE_PROVIDER_ID
    );
});

const isAnonymousUser = Schema.is(Schema.Struct({ isAnonymous: Schema.Literal(true) }));

const prepareForGuest = FunctionImpl.make(
    spec,
    "prepareForGuest",
    Effect.fn("AccountDeletion.prepareForGuest")(
        function* prepareForGuest({ userId }) {
            const ctx = yield* MutationCtx;
            const user = yield* Effect.promise(() =>
                ctx.runQuery(components.betterAuth.adapter.findOne, {
                    model: "user",
                    where: [{ field: "_id", operator: "eq", value: userId }],
                })
            );
            if (user === null) {
                return null;
            }
            if (!isAnonymousUser(user)) {
                return yield* new DeletionRefused({ reason: "notGuest" });
            }
            if (yield* hasProviderToRevoke(userId)) {
                return yield* new DeletionRefused({ reason: "providerLinked" });
            }
            const issuer = Option.getOrUndefined(yield* convexSiteUrl);
            const tokenIdentifier = issuer === undefined ? undefined : `${issuer}|${userId}`;
            const { phase, resumeSecret } = yield* prepareJob(userId, tokenIdentifier, "guest");
            return { phase, resumeSecret };
        },
        Effect.catchTags({
            DeletionRefused: ({ _tag, reason }) => Effect.die(new ConvexError({ _tag, reason })),
            DeletionUnconfigured: dieAsConvexError,
        }),
        Effect.orDie
    )
);

const MAX_GUEST_DELETION_STEPS = 1000;

const startForGuest = FunctionImpl.make(
    spec,
    "startForGuest",
    Effect.fn("AccountDeletion.startForGuest")(function* startForGuest(args) {
        const { runMutation } = yield* MutationRunner;
        const { runAction } = yield* ActionRunner;
        const job = yield* runMutation(refs.internal.accountDeletion.prepareForGuest, args);
        if (job === null) {
            return { deleted: false };
        }
        const resume = { resumeSecret: job.resumeSecret };
        const deletion = refs.public.accountDeletion;
        let { phase } = job;
        if (phase === "prepared") {
            ({ phase } = yield* runMutation(deletion.recordCredentialOnly, resume));
        }
        for (let step = 0; step < MAX_GUEST_DELETION_STEPS; step += 1) {
            ({ phase } =
                phase === "purged"
                    ? yield* runAction(deletion.eraseBilling, resume)
                    : yield* runMutation(deletion.advance, resume));
            if (phase === "complete") {
                return { deleted: true };
            }
        }
        return yield* Effect.die(new Error(`Guest deletion did not finish at phase ${phase}`));
    }, Effect.orDie)
);

const submitGoogleLocalReceipt = FunctionImpl.make(
    spec,
    "submitGoogleLocalReceipt",
    Effect.fn("AccountDeletion.submitGoogleLocalReceipt")(
        function* submitGoogleLocalReceipt(args) {
            const writer = yield* DatabaseWriter;
            const job = yield* jobForSecret(args.resumeSecret);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            yield* requireUnexpiredDeletionJob(job);
            if (deletionStarted(job)) {
                return publicStatus(job);
            }
            const consumed = yield* consumeGoogleLocalReceipt(job, args.receiptChallenge);
            yield* writer.table(accountDeletionJobsTable).patch(job._id, {
                googleReceiptChallengeHash: null,
                googleReceiptDigest: consumed.googleReceiptDigest,
                phase: consumed.phase,
                provider: consumed.provider,
            });
            yield* revokeAccess(job.userId);
            return publicStatus(consumed);
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

const recordAppleRevocation = FunctionImpl.make(
    spec,
    "recordAppleRevocation",
    Effect.fn("AccountDeletion.recordAppleRevocation")(
        function* recordAppleRevocation(args) {
            const writer = yield* DatabaseWriter;
            const job = yield* jobForSecret(args.resumeSecret);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            yield* requireUnexpiredDeletionJob(job);
            if (deletionStarted(job)) {
                return publicStatus(job);
            }
            yield* writer
                .table(accountDeletionJobsTable)
                .patch(job._id, { phase: "providersRevoked", provider: "appleServerRevoked" });
            yield* revokeAccess(job.userId);
            return publicStatus({ ...job, phase: "providersRevoked" });
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

/** A password account has no provider to revoke, so this only checks that it really has none. */
const recordCredentialOnly = FunctionImpl.make(
    spec,
    "recordCredentialOnly",
    Effect.fn("AccountDeletion.recordCredentialOnly")(
        function* recordCredentialOnly(args) {
            const writer = yield* DatabaseWriter;
            const job = yield* jobForSecret(args.resumeSecret);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            yield* requireUnexpiredDeletionJob(job);
            if (deletionStarted(job)) {
                return publicStatus(job);
            }
            const { userId } = job;
            if (!userId) {
                return yield* new DeletionRefused({ reason: "missingUserLinkage" });
            }
            if (yield* hasProviderToRevoke(userId)) {
                return yield* new DeletionRefused({ reason: "providerLinked" });
            }
            yield* writer
                .table(accountDeletionJobsTable)
                .patch(job._id, { phase: "providersRevoked", provider: "credentialOnly" });
            yield* revokeAccess(userId);
            return publicStatus({ ...job, phase: "providersRevoked" });
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

/** Better Auth's user cascade is off (`lib/betterAuth.ts`), so these are ours; `deleteMany` takes one page per call. */
const deleteAuthRows = Effect.fn("AccountDeletion.deleteAuthRows")(function* deleteAuthRows(
    model: "account" | "session",
    userId: string,
    drain = false
) {
    const ctx = yield* MutationCtx;
    let cursor: string | null = null;
    let done = false;
    // Each page's cursor is the next request's argument.
    while (!done) {
        const paginationOpts = { cursor, numItems: AUTH_DELETE_PAGE };
        // SAFETY: as in the `deleteOne` call in `advance`.
        const page = (yield* Effect.promise(() =>
            ctx.runMutation(
                components.betterAuth.adapter.deleteMany as never,
                {
                    input: { model, where: [{ field: "userId", operator: "eq", value: userId }] },
                    paginationOpts,
                } as never
            )
        )) as { continueCursor: string; isDone: boolean };
        done = page.isDone;
        cursor = page.continueCursor;
        if (!drain) {
            break;
        }
    }
    return done;
});

const hasAccessToken = Schema.is(Schema.Struct({ accessToken: Schema.NonEmptyString }));

const revokeNotion = Effect.fn("AccountDeletion.revokeNotion")(function* revokeNotion(userId: string) {
    const ctx = yield* MutationCtx;
    const scheduler = yield* Scheduler;
    const accounts = yield* Effect.promise(() =>
        ctx.runQuery(components.betterAuth.adapter.findMany, {
            model: "account",
            paginationOpts: { cursor: null, numItems: AUTH_DELETE_PAGE },
            where: [
                { field: "userId", operator: "eq", value: userId },
                { field: "providerId", operator: "eq", value: NOTION_PROVIDER_ID },
            ],
        })
    );
    for (const account of accounts.page) {
        if (hasAccessToken(account)) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.notion.revoke, {
                accessToken: account.accessToken,
            });
        }
    }
});

const decodeStoredTokens = Schema.decodeUnknownOption(
    Schema.Struct({
        accessToken: Schema.optional(Schema.NullOr(Schema.String)),
        providerId: Schema.Literals([APPLE_PROVIDER_ID, GOOGLE_PROVIDER_ID]),
        refreshToken: Schema.optional(Schema.NullOr(Schema.String)),
    })
);

const revokeLinkedProviders = Effect.fn("AccountDeletion.revokeLinkedProviders")(function* revokeLinkedProviders(
    userId: string
) {
    const ctx = yield* MutationCtx;
    const scheduler = yield* Scheduler;
    const accounts = yield* Effect.promise(() =>
        ctx.runQuery(components.betterAuth.adapter.findMany, {
            model: "account",
            paginationOpts: { cursor: null, numItems: AUTH_DELETE_PAGE },
            where: [{ field: "userId", operator: "eq", value: userId }],
        })
    );
    for (const account of accounts.page) {
        const stored = decodeStoredTokens(account);
        const token = Option.isSome(stored) ? (stored.value.refreshToken ?? stored.value.accessToken) : null;
        if (Option.isSome(stored) && token) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.accountDeletion.revokeProviderToken, {
                provider: stored.value.providerId,
                token,
            });
        }
    }
});

const revokeProviderToken = FunctionImpl.make(
    spec,
    "revokeProviderToken",
    Effect.fn("AccountDeletion.revokeProviderToken")(function* revokeProviderToken(args) {
        const ctx = yield* ActionCtx;
        const token = yield* Effect.promise(() => decryptStoredToken(ctx, args.token));
        const apple = yield* appleConfig;
        const revoked: Effect.Effect<
            void,
            AppleLifecycleError | GoogleLifecycleError | HttpClientError,
            HttpClient.HttpClient
        > =
            args.provider === GOOGLE_PROVIDER_ID
                ? revokeGoogleToken(token)
                : revokeAppleToken(Option.isSome(apple) ? appleRevokeClients(apple.value) : [], token);
        yield* revoked.pipe(
            Effect.provide(outboundHttp),
            Effect.catchCause((cause) => Console.error("Provider token revocation failed", cause))
        );
        return null;
    }, Effect.orDie)
);

// Each grant can cost 2,001 deletes. Leave room in the 16,000-write transaction for the rest of the sweep.
const GRANT_DELETE_PAGE = 6;

const revokeAgentConnections = Effect.fn("AccountDeletion.revokeAgentConnections")(function* revokeAgentConnections(
    userId: string
) {
    const ctx = yield* MutationCtx;
    const grants = yield* Effect.promise(() => ctx.runQuery(components.mcp.grants.list, { userId }));
    yield* Effect.all(
        grants
            .slice(0, GRANT_DELETE_PAGE)
            .map((grant) =>
                Effect.promise(() => ctx.runMutation(components.mcp.grants.revoke, { grantId: grant._id, userId }))
            ),
        { concurrency: "unbounded", discard: true }
    );
    return grants.length <= GRANT_DELETE_PAGE;
});

const revokeAccess = Effect.fn("AccountDeletion.revokeAccess")(function* revokeAccess(userId: string | null) {
    if (userId === null) {
        return true;
    }
    const sessions = yield* deleteAuthRows("session", userId);
    const grants = yield* revokeAgentConnections(userId);
    const keys = yield* deleteCaptureKeys(yield* MutationCtx, userId);
    return sessions && grants && keys;
});

type DeletionJobDoc = typeof accountDeletionJobsTable.Doc.Type;
type DeletionStatus = ReturnType<typeof publicStatus>;

const advanceJob = Effect.fn("AccountDeletion.advanceJob")(function* advanceJob(job: DeletionJobDoc) {
    const ctx = yield* MutationCtx;
    const writer = yield* DatabaseWriter;
    if (job.phase === "complete") {
        return publicStatus(job);
    }
    yield* requireUnexpiredDeletionJob(job);
    if (job.phase === "prepared" || job.provider === null) {
        return yield* new DeletionRefused({ reason: "revocationRequired" });
    }
    const { userId } = job;
    if (!userId) {
        return yield* new DeletionRefused({ reason: "missingUserLinkage" });
    }
    if (job.phase === "providersRevoked" || job.phase === "purging") {
        if (!(yield* revokeAccess(userId))) {
            return publicStatus(job);
        }
        const result = yield* purgeUserBatch(ctx, userId);
        if (!result.done) {
            if (job.phase === "providersRevoked") {
                yield* writer.table(accountDeletionJobsTable).patch(job._id, { phase: "purging" });
            }
            return publicStatus(job);
        }
        yield* writer.table(accountDeletionJobsTable).patch(job._id, { phase: "purged" });
        return publicStatus({ ...job, phase: "purged" });
    }
    if (job.phase === "purged") {
        // A second run of the same deletion can land here while the first one erases billing.
        return publicStatus(job);
    }
    if (job.phase === "billingErased") {
        yield* writer.table(accountDeletionJobsTable).patch(job._id, { phase: "authDeleting" });
        return publicStatus({ ...job, phase: "authDeleting" });
    }
    // Everything below removes the user, so a new phase has to be handled above.
    job.phase satisfies "authDeleting";
    if (!(yield* revokeAccess(userId))) {
        return publicStatus(job);
    }
    // Finish the last sweep and remove the user atomically so a late writer cannot slip between them.
    const sweep = yield* purgeUserBatch(ctx, userId);
    if (!sweep.done) {
        return publicStatus(job);
    }
    yield* Effect.promise(() => revenuecat.deleteCustomer(ctx, { appUserId: userId }));
    yield* forgetUsage(userId, job.tokenIdentifier);
    yield* revokeNotion(userId);
    yield* revokeLinkedProviders(userId);
    yield* deleteAuthRows("account", userId, true);
    // SAFETY: the component types its references against its own generated api, which this app does not
    // import.
    yield* Effect.promise(async () => {
        // SAFETY: as above.
        await ctx.runMutation(
            components.betterAuth.adapter.deleteOne as never,
            {
                input: { model: "user", where: [{ field: "_id", operator: "eq", value: userId }] },
            } as never
        );
    });
    yield* writer
        .table(accountDeletionJobsTable)
        .patch(job._id, { phase: "complete", tokenIdentifier: undefined, userId: null });
    return { errorCode: null, phase: "complete" as const };
});

const jobById = Effect.fn("AccountDeletion.jobById")(function* jobById(jobId: DeletionJobDoc["_id"]) {
    const reader = yield* DatabaseReader;
    return yield* reader
        .table(accountDeletionJobsTable)
        .get(jobId)
        .pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));
});

const advance = FunctionImpl.make(
    spec,
    "advance",
    Effect.fn("AccountDeletion.advance")(
        function* advance(args) {
            const job = yield* jobForSecret(args.resumeSecret);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            return yield* advanceJob(job);
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

/** Checked in every by-id step, not only when queued: a guest's retry can renew `expiresAt` meanwhile. */
const finishable = (job: DeletionJobDoc, now: number) =>
    job.phase !== "prepared" &&
    job.phase !== "complete" &&
    job.provider !== null &&
    job.userId !== null &&
    job.expiresAt < now - ABANDONED_GRACE_MS &&
    // `cleanupExpired` hands these accounts back instead: nothing upstream was revoked for them.
    !(job.phase === "providersRevoked" && (job.provider === "googleLocalReceipt" || job.provider === "credentialOnly"));

const advanceById = FunctionImpl.make(
    spec,
    "advanceById",
    Effect.fn("AccountDeletion.advanceById")(
        function* advanceById({ jobId }) {
            const job = yield* jobById(jobId);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            if (job.phase === "complete") {
                return publicStatus(job);
            }
            if (!finishable(job, yield* Clock.currentTimeMillis)) {
                return null;
            }
            const status = yield* advanceJob(job);
            if (status.phase === "complete" && job.userId !== null) {
                // In the same transaction as completion, so a run that dies right after cannot lose it. The account sat
                // with live sessions past its TTL, so erase its upstream copies once more now that it is gone.
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.accountDeletion.eraseLateWrites, {
                    attempt: 1,
                    userId: job.userId,
                });
            }
            return status;
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

// Longer than any action can run, so a live holder never loses its claim; a crashed one frees it after this.
const RUN_LIMIT_MS = 40 * 60 * 1000;
const BILLING_WAIT = Duration.seconds(2);
const LATE_INGEST_ERASE = Duration.minutes(15);
const BILLING_WAIT_ROUNDS = 30;

const claimBilling = FunctionImpl.make(
    spec,
    "claimBilling",
    Effect.fn("AccountDeletion.claimBilling")(
        function* claimBilling({ target }) {
            const writer = yield* DatabaseWriter;
            const job = "jobId" in target ? yield* jobById(target.jobId) : yield* jobForSecret(target.resumeSecret);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            const now = yield* Clock.currentTimeMillis;
            if ("jobId" in target && job.phase !== "complete" && !finishable(job, now)) {
                return { kind: "leave" as const };
            }
            yield* requireUnexpiredDeletionJob(job);
            if (job.phase === "providersRevoked" || job.phase === "purging" || job.phase === "prepared") {
                return yield* new DeletionRefused({ reason: "purgeRequired" });
            }
            if (job.phase !== "purged") {
                job.phase satisfies "authDeleting" | "billingErased" | "complete";
                return { kind: "done" as const, status: publicStatus(job) };
            }
            const { userId } = job;
            if (!userId) {
                return yield* new DeletionRefused({ reason: "missingUserLinkage" });
            }
            // Two phones can each confirm their own job for one account, so the claim covers the user, not the job.
            const siblings = yield* (yield* DatabaseReader)
                .table(accountDeletionJobsTable)
                .index("by_userId", (q) => q.eq("userId", userId))
                .take(DELETION_JOBS_PER_USER);
            if (
                siblings.some(
                    ({ billingClaimedUntil }) => billingClaimedUntil !== undefined && billingClaimedUntil > now
                )
            ) {
                return { kind: "busy" as const };
            }
            const claimedUntil = now + RUN_LIMIT_MS;
            yield* writer.table(accountDeletionJobsTable).patch(job._id, { billingClaimedUntil: claimedUntil });
            return { claimedUntil, jobId: job._id, kind: "erase" as const, userId };
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

const releaseBillingClaim = FunctionImpl.make(
    spec,
    "releaseBillingClaim",
    Effect.fn("AccountDeletion.releaseBillingClaim")(function* releaseBillingClaim({ claimedUntil, jobId }) {
        const writer = yield* DatabaseWriter;
        const job = yield* jobById(jobId);
        if (job?.billingClaimedUntil === claimedUntil) {
            yield* writer.table(accountDeletionJobsTable).patch(job._id, { billingClaimedUntil: undefined });
        }
        return null;
    }, Effect.orDie)
);

const recordBillingErased = FunctionImpl.make(
    spec,
    "recordBillingErased",
    Effect.fn("AccountDeletion.recordBillingErased")(
        function* recordBillingErased({ claimedUntil, jobId }) {
            const ctx = yield* MutationCtx;
            const writer = yield* DatabaseWriter;
            const job = yield* jobById(jobId);
            if (!job) {
                return yield* new DeletionRefused({ reason: "notFound" });
            }
            // A run whose claim lapsed and was taken over leaves the phase to the run that holds it now.
            if (job.phase !== "purged" || job.billingClaimedUntil !== claimedUntil) {
                return publicStatus(job);
            }
            const { userId } = job;
            if (!userId) {
                return yield* new DeletionRefused({ reason: "missingUserLinkage" });
            }
            yield* Effect.promise(() => revenuecat.deleteCustomer(ctx, { appUserId: userId }));
            yield* writer
                .table(accountDeletionJobsTable)
                .patch(job._id, { billingClaimedUntil: undefined, phase: "billingErased" });
            return publicStatus({ ...job, phase: "billingErased" });
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

const eraseUpstreamBilling = Effect.fn("AccountDeletion.eraseUpstreamBilling")(function* eraseUpstreamBilling(
    appUserId: string
) {
    const { runQuery } = yield* QueryRunner;
    const { runMutation } = yield* MutationRunner;
    const ctx = yield* ActionCtx;
    const holders = yield* runQuery(refs.internal.banking.holdersOf, { userId: appUserId });
    const stored = yield* runQuery(refs.internal.banking.accountsOf, { userId: appUserId });
    const accounts = [];
    for (const account of stored) {
        if (account.grant === null) {
            accounts.push(account);
            continue;
        }
        const grant = yield* tryOpenGrant(ctx, account.grant);
        if (Option.isNone(grant)) {
            // One unreadable grant must not block deletion, or the same row fails every retry.
            yield* Console.warn(
                `[banking] cannot open ${account.provider} grant for ${account.accountId}; skipping its disconnect`
            );
            continue;
        }
        accounts.push({ ...account, grant: grant.value });
    }
    yield* eraseStripeCustomer(appUserId).pipe(Effect.provide(outboundHttp));
    yield* eraseUpstreamCustomer(appUserId).pipe(Effect.provide(outboundHttp));
    yield* erasePostHogPerson(appUserId).pipe(Effect.provide(outboundHttp));
    // PostHog ingests asynchronously, so an event sent just before this erase can land after it.
    yield* (yield* Scheduler).runAfter(LATE_INGEST_ERASE, refs.internal.accountDeletion.eraseLateWrites, {
        attempt: 1,
        userId: appUserId,
    });
    yield* forgetBankUser(appUserId, holders, accounts).pipe(Effect.provide(outboundHttp));
    yield* runMutation(refs.internal.banking.dropHolders, { userId: appUserId });
    // The disconnect above reads each row's grant, so the rows can only go once it has run.
    let drained = false;
    while (!drained) {
        drained = yield* runMutation(refs.internal.banking.dropAccounts, { userId: appUserId });
    }
});

/** A phone and the abandoned-job finisher can both reach `purged`; the claim lets only one of them call upstream. */
const eraseBillingFor = Effect.fn("AccountDeletion.eraseBillingFor")(function* eraseBillingFor(
    target: { readonly jobId: DeletionJobDoc["_id"] } | { readonly resumeSecret: string }
) {
    const { runMutation } = yield* MutationRunner;
    for (let round = 0; round < BILLING_WAIT_ROUNDS; round += 1) {
        const claim = yield* runMutation(refs.internal.accountDeletion.claimBilling, { target });
        if (claim.kind === "leave") {
            return null;
        }
        if (claim.kind === "done") {
            return claim.status;
        }
        if (claim.kind === "erase") {
            const { claimedUntil, jobId } = claim;
            yield* eraseUpstreamBilling(claim.userId).pipe(
                Effect.onError(() =>
                    runMutation(refs.internal.accountDeletion.releaseBillingClaim, { claimedUntil, jobId }).pipe(
                        Effect.ignore
                    )
                )
            );
            return yield* runMutation(refs.internal.accountDeletion.recordBillingErased, { claimedUntil, jobId });
        }
        // Shipped phones call again at once on `purged`, so waiting here keeps them from spinning.
        yield* Effect.sleep(BILLING_WAIT);
    }
    return { errorCode: null, phase: "purged" as const };
});

const eraseBilling = FunctionImpl.make(
    spec,
    "eraseBilling",
    Effect.fn("AccountDeletion.eraseBilling")(function* eraseBilling({ resumeSecret }) {
        const status = yield* eraseBillingFor({ resumeSecret });
        return status ?? (yield* Effect.die(new Error("A phone's own job is never left to the finisher")));
    }, Effect.orDie)
);

const eraseLateWrites = FunctionImpl.make(
    spec,
    "eraseLateWrites",
    Effect.fn("AccountDeletion.eraseLateWrites")(function* eraseLateWrites({ userId, attempt }) {
        const { runQuery } = yield* QueryRunner;
        if (!(yield* runQuery(refs.internal.accountDeletion.billingPassed, { userId }))) {
            return null;
        }
        const results = yield* Effect.all(
            [eraseStripeCustomer(userId), eraseUpstreamCustomer(userId), erasePostHogPerson(userId)],
            { concurrency: "unbounded", mode: "result" }
        ).pipe(Effect.provide(outboundHttp));
        const unfinished = results.filter((result) => result._tag === "Failure" || result.success === false);
        if (unfinished.length === 0) {
            return null;
        }
        if (attempt >= 3) {
            yield* Console.error("[accountDeletion] late writes could not be erased", unfinished);
            return null;
        }
        yield* (yield* Scheduler).runAfter(
            Duration.minutes(2 ** (attempt - 1)),
            refs.internal.accountDeletion.eraseLateWrites,
            {
                attempt: attempt + 1,
                userId,
            }
        );
        return null;
    }, Effect.orDie)
);

const poll = FunctionImpl.make(
    spec,
    "poll",
    Effect.fn("AccountDeletion.poll")(function* poll(args) {
        const job = yield* jobForSecret(args.resumeSecret);
        if (!job) {
            return null;
        }
        // Nothing writes the job when it merely expires, so a subscriber would keep the old phase.
        if (job.phase === "prepared" && job.expiresAt <= (args.at ?? (yield* Clock.currentTimeMillis))) {
            return null;
        }
        return publicStatus(job);
    }, Effect.orDie)
);

const resumeUserId = FunctionImpl.make(
    spec,
    "resumeUserId",
    Effect.fn("AccountDeletion.resumeUserId")(
        function* resumeUserId(args) {
            const job = yield* jobForSecret(args.resumeSecret);
            if (!job) {
                return yield* new DeletionRefused({ reason: "cannotRevokeApple" });
            }
            yield* requireUnexpiredDeletionJob(job);
            if (deletionStarted(job)) {
                return null;
            }
            if (!job.userId) {
                return yield* new DeletionRefused({ reason: "cannotRevokeApple" });
            }
            return job.userId;
        },
        refusedAsConvexError,
        Effect.orDie
    )
);

const cleanupExpired = FunctionImpl.make(
    spec,
    "cleanupExpired",
    Effect.fn("AccountDeletion.cleanupExpired")(function* cleanupExpired() {
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const now = yield* Clock.currentTimeMillis;
        const expired = (phase: "prepared" | "complete") =>
            reader
                .table(accountDeletionJobsTable)
                .index("by_phase_and_expiresAt", (q) => q.eq("phase", phase).lt("expiresAt", now))
                .take(CLEANUP_BATCH);
        // By provider, so Apple jobs the finisher keeps retrying cannot fill the page these need.
        const revokedNothing = (provider: "googleLocalReceipt" | "credentialOnly") =>
            reader
                .table(accountDeletionJobsTable)
                .index("by_phase_provider_and_expiresAt", (q) =>
                    q.eq("phase", "providersRevoked").eq("provider", provider).lt("expiresAt", now)
                )
                .take(CLEANUP_BATCH);
        const batches = yield* Effect.all(
            [
                expired("prepared"),
                expired("complete"),
                revokedNothing("googleLocalReceipt"),
                revokedNothing("credentialOnly"),
            ],
            { concurrency: "unbounded" }
        );
        const jobs = batches.flat();
        yield* Effect.all(
            jobs.map((job) => writer.table(accountDeletionJobsTable).delete(job._id)),
            { concurrency: "unbounded", discard: true }
        );
        return null;
    }, Effect.orDie)
);

const PROVIDERS = ["appleServerRevoked", "googleLocalReceipt", "credentialOnly"] as const;
const FINISHABLE = [
    ["providersRevoked", "appleServerRevoked"],
    ...(["purging", "purged", "billingErased", "authDeleting"] as const).flatMap((phase) =>
        PROVIDERS.map((provider) => [phase, provider] as const)
    ),
] as const;
const FINISH_SCAN = 50;
const MAX_FINISH_STEPS = 1000;

/** Past `prepared` the owner has confirmed and every step left runs on the server, so a lost phone can't strand it. */
const finishAbandoned = FunctionImpl.make(
    spec,
    "finishAbandoned",
    Effect.fn("AccountDeletion.finishAbandoned")(function* finishAbandoned() {
        const reader = yield* DatabaseReader;
        const scheduler = yield* Scheduler;
        const now = yield* Clock.currentTimeMillis;
        // Least recently tried first (never tried sorts first), per phase and provider, so jobs that keep failing take
        // turns with the rest and jobs the finisher must skip never fill a page; only live deletions are left unset.
        const batches = yield* Effect.all(
            FINISHABLE.map(([phase, provider]) =>
                reader
                    .table(accountDeletionJobsTable)
                    .index("by_phase_provider_and_lastFinishAt", (q) => q.eq("phase", phase).eq("provider", provider))
                    .take(FINISH_SCAN)
            ),
            { concurrency: "unbounded" }
        );
        const due = batches
            .flat()
            .filter((job) => finishable(job, now))
            .sort((a, b) => (a.lastFinishAt ?? 0) - (b.lastFinishAt ?? 0))
            .slice(0, FINISH_BATCH);
        for (const job of due) {
            yield* scheduler.runAfter(Duration.zero, refs.internal.accountDeletion.finishJob, { jobId: job._id });
        }
        return null;
    }, Effect.orDie)
);

const finishJob = FunctionImpl.make(
    spec,
    "finishJob",
    Effect.fn("AccountDeletion.finishJob")(function* finishJob({ jobId }) {
        const { runMutation } = yield* MutationRunner;
        const { runQuery } = yield* QueryRunner;
        const run = yield* runMutation(refs.internal.accountDeletion.beginFinish, { jobId });
        if (run === null) {
            return null;
        }
        let { alerted } = run;
        const report = Effect.fn("AccountDeletion.reportStuck")(function* reportStuck(cause: unknown) {
            const phase = (yield* runQuery(refs.internal.accountDeletion.phaseOf, { jobId })) ?? run.phase;
            yield* Console.error("[accountDeletion] abandoned deletion did not finish", phase, cause);
            if (alerted) {
                return;
            }
            // Recorded only once delivered, so a failed send is tried again on the next run.
            alerted = yield* captureBackendAlert("account_deletion_stuck", { phase, provider: run.provider });
            if (alerted) {
                yield* runMutation(refs.internal.accountDeletion.settleFinish, { alerted: true, done: false, jobId });
            }
        });
        // The previous run never settled: it died at the action time limit, or its alert never went out.
        if (run.interrupted) {
            yield* report("previous run did not settle");
        }
        const drive = Effect.gen(function* drive() {
            let phase: DeletionJob["phase"] = "providersRevoked";
            for (let step = 0; step < MAX_FINISH_STEPS && phase !== "complete"; step += 1) {
                const status: DeletionStatus | null =
                    phase === "purged"
                        ? yield* eraseBillingFor({ jobId })
                        : yield* runMutation(refs.internal.accountDeletion.advanceById, { jobId });
                // Null means the job is no longer abandoned; still `purged` means a phone held the claim all along.
                if (status === null || (phase === "purged" && status.phase === "purged")) {
                    return "yielded" as const;
                }
                ({ phase } = status);
            }
            return phase;
        });
        const finished = yield* Effect.exit(drive);
        if (Exit.isSuccess(finished) && finished.value === "complete") {
            return null;
        }
        if (Exit.isFailure(finished) || finished.value !== "yielded") {
            yield* report(finished);
        }
        // An undelivered alert keeps the run marked unsettled, so the next run sends it again.
        if (alerted || (Exit.isSuccess(finished) && finished.value === "yielded")) {
            yield* runMutation(refs.internal.accountDeletion.settleFinish, { alerted: false, done: true, jobId });
        }
        return null;
    }, Effect.orDie)
);

// Public statuses fold `purging` into `providersRevoked`, so the alert reads the job itself.
const phaseOf = FunctionImpl.make(
    spec,
    "phaseOf",
    Effect.fn("AccountDeletion.phaseOf")(function* phaseOf({ jobId }) {
        return (yield* jobById(jobId))?.phase ?? null;
    }, Effect.orDie)
);

const beginFinish = FunctionImpl.make(
    spec,
    "beginFinish",
    Effect.fn("AccountDeletion.beginFinish")(function* beginFinish({ jobId }) {
        const writer = yield* DatabaseWriter;
        const job = yield* jobById(jobId);
        const now = yield* Clock.currentTimeMillis;
        if (!job || !finishable(job, now)) {
            return null;
        }
        // Another run, from the cron or by hand, is still within the action time limit.
        if (job.finishStartedAt !== undefined && now - job.finishStartedAt < RUN_LIMIT_MS) {
            return null;
        }
        yield* writer.table(accountDeletionJobsTable).patch(job._id, { finishStartedAt: now, lastFinishAt: now });
        return {
            alerted: job.stuckAlertedAt !== undefined,
            interrupted: job.finishStartedAt !== undefined,
            phase: job.phase,
            provider: job.provider ?? "none",
        };
    }, Effect.orDie)
);

const settleFinish = FunctionImpl.make(
    spec,
    "settleFinish",
    Effect.fn("AccountDeletion.settleFinish")(function* settleFinish({ alerted, done, jobId }) {
        const writer = yield* DatabaseWriter;
        const job = yield* jobById(jobId);
        if (job && alerted) {
            yield* writer
                .table(accountDeletionJobsTable)
                .patch(job._id, { stuckAlertedAt: yield* Clock.currentTimeMillis });
        }
        if (job && done) {
            yield* writer.table(accountDeletionJobsTable).patch(job._id, { finishStartedAt: undefined });
        }
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(FunctionImpl.make(spec, "onCreate", onCreate)),
    Layer.provide(isLive),
    Layer.provide(billingPassed),
    Layer.provide(eraseLateWrites),
    Layer.provide(isDeletingQuery),
    Layer.provide(prepare),
    Layer.provide(prepareForGuest),
    Layer.provide(startForGuest),
    Layer.provide(submitGoogleLocalReceipt),
    Layer.provide(recordAppleRevocation),
    Layer.provide(recordCredentialOnly),
    Layer.provide([advance, advanceById]),
    Layer.provide([claimBilling, releaseBillingClaim, recordBillingErased]),
    Layer.provide(eraseBilling),
    Layer.provide(poll),
    Layer.provide(resumeUserId),
    Layer.provide(revokeProviderToken),
    Layer.provide(cleanupExpired),
    Layer.provide([finishAbandoned, finishJob, phaseOf, beginFinish, settleFinish]),
    GroupImpl.finalize
);
