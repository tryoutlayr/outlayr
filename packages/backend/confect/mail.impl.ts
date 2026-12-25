import { PRO_ENTITLEMENT_ID } from "@outlayr/money/contract";
import { productNewsOnByDefault } from "@outlayr/shared/consent";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { components } from "../convex/_generated/api";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    DatabaseReader,
    DatabaseWriter,
    MutationCtx,
    MutationRunner,
    QueryCtx,
    Scheduler,
} from "./_generated/services";
import mailState from "./_generated/tables/mailState";
import { requireUserId } from "./lib/auth";
import { dieAsConvexError } from "./lib/convexError";
import { recipientOf, verifiedUser } from "./lib/mailRecipient";
import { saveState, stateOf } from "./lib/mailState";
import type { MailState } from "./lib/mailState";
import { captureBackendAlert } from "./lib/posthog";
import { liftOptOut, newsAvailable, optOutAt, optOutPage, writeNewsProperties } from "./lib/posthogMessaging";
import { queueNews, refreshContact } from "./lib/productNews";
import { refsTo } from "./lib/refsTo";
import { liveUser } from "./lib/syncGuards";
import spec from "./mail.spec";
import mailDeliverySpec from "./mailDelivery.spec";
import { isPro } from "./revenuecat";

const refs = refsTo({ mail: spec, mailDelivery: mailDeliverySpec });

const ANONYMOUS_PREFIX = "$RCAnonymousID:";
const LEASE_MS = Duration.toMillis(Duration.minutes(2));
const RECHECK_MS = Duration.toMillis(Duration.days(1));
const CONFIRM_MS = Duration.toMillis(Duration.minutes(15));
const STUCK_AFTER_MS = Duration.toMillis(Duration.hours(1));
const RESUME_BATCH = 100;
// Older accounts can still verify an address again. They get the question, not the default-on switch.
const NEW_ACCOUNT_MS = Duration.toMillis(Duration.days(1));

const decodeProviders = Schema.decodeUnknownOption(Schema.Array(Schema.Struct({ providerId: Schema.String })));

const claimWelcome = FunctionImpl.make(
    spec,
    "claimWelcome",
    Effect.fn("Mail.claimWelcome")(function* claimWelcome({ language, userId }) {
        const state = yield* stateOf(userId);
        if (state?.welcomedAt != null) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        const user = yield* liveUser(userId);
        const newAccount = user !== null && now - user.createdAt < NEW_ACCOUNT_MS;
        if (!(yield* saveState(userId, state, { language, newAccount, welcomedAt: now }))) {
            return null;
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.mailDelivery.sendWelcome, { userId });
        return null;
    }, Effect.orDie)
);

const rememberLanguage = FunctionImpl.make(
    spec,
    "rememberLanguage",
    Effect.fn("Mail.rememberLanguage")(function* rememberLanguage({ language, userId }) {
        const state = yield* stateOf(userId);
        if (state?.language === language) {
            return null;
        }
        if (yield* saveState(userId, state, { language })) {
            yield* refreshContact(userId);
        }
        return null;
    }, Effect.orDie)
);

const welcomeRecipient = FunctionImpl.make(
    spec,
    "welcomeRecipient",
    Effect.fn("Mail.welcomeRecipient")(function* welcomeRecipient({ userId }) {
        const user = yield* verifiedUser(userId);
        if (Option.isNone(user)) {
            return null;
        }
        const ctx = yield* QueryCtx;
        const accounts = yield* Effect.promise(() =>
            ctx.runQuery(components.betterAuth.adapter.findMany, {
                model: "account",
                paginationOpts: { cursor: null, numItems: 10 },
                where: [{ field: "userId", operator: "eq", value: userId }],
            })
        );
        const providers = Option.getOrElse(decodeProviders(accounts.page), () => []).map(
            ({ providerId }) => providerId
        );
        const provider: "apple" | "email" | "google" =
            providers.find((id) => id === "apple" || id === "google") ?? "email";
        const state = yield* stateOf(userId);
        return { email: user.value.email, language: state?.language ?? "en", provider };
    }, Effect.orDie)
);

const claimPro = FunctionImpl.make(
    spec,
    "claimPro",
    Effect.fn("Mail.claimPro")(function* claimPro(args) {
        const userId = args.appUserId;
        if (args.isSandbox || args.entitlementId !== PRO_ENTITLEMENT_ID || userId.startsWith(ANONYMOUS_PREFIX)) {
            return null;
        }
        const state = yield* stateOf(userId);
        if (state?.proSentAt != null) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        if (!(yield* saveState(userId, state, { proSentAt: now }))) {
            return null;
        }
        const scheduler = yield* Scheduler;
        yield* scheduler.runAfter(Duration.zero, refs.internal.mailDelivery.sendPro, {
            expiresAtMs: args.expiresAtMs,
            familyShared: args.ownershipType === "FAMILY_SHARED",
            productId: args.productId,
            store: args.store,
            userId,
        });
        return null;
    }, Effect.orDie)
);

const recipient = FunctionImpl.make(
    spec,
    "recipient",
    Effect.fn("Mail.recipient")(function* recipient({ userId }) {
        const found = yield* recipientOf(userId);
        return found === null ? null : { ...found, userId };
    }, Effect.orDie)
);

const productNews = FunctionImpl.make(
    spec,
    "productNews",
    Effect.fn("Mail.productNews")(
        function* productNews() {
            const ctx = yield* QueryCtx;
            const userId = yield* requireUserId(ctx);
            const state = yield* stateOf(userId);
            const user = yield* verifiedUser(userId);
            const email = Option.isSome(user) ? user.value.email : null;
            const available = yield* newsAvailable;
            const choice = state?.productNews?.choice ?? "unanswered";
            const recent = (yield* Clock.currentTimeMillis) - (state?.welcomedAt ?? 0) < NEW_ACCOUNT_MS;
            const due = state?.newAccount && recent ? "signup" : "ask";
            const prompt = available && email && choice === "unanswered" ? due : null;
            return { available, choice, email, prompt } as const;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const publishing = Effect.fn("Mail.publishing")(function* publishing(email: string, except: string) {
    const states = yield* (yield* DatabaseReader)
        .table(mailState)
        .index("by_newsEmail", (q) => q.eq("newsEmail", email))
        .collect();
    return states.filter(({ userId }) => userId !== except);
});

// The address is verified here, so an account still sending to it has moved on without telling us.
const refreshPreviousOwners = Effect.fn("Mail.refreshPreviousOwners")(function* refreshPreviousOwners(
    email: string,
    userId: string
) {
    for (const other of yield* publishing(email, userId)) {
        yield* refreshContact(other.userId);
    }
});

const setProductNews = FunctionImpl.make(
    spec,
    "setProductNews",
    Effect.fn("Mail.setProductNews")(
        function* setProductNews({ choice, countryCode, source }) {
            const userId = yield* requireUserId(yield* MutationCtx);
            const state = yield* stateOf(userId);
            // A prompt left open on one device must not overwrite an answer given on another. Enrolment is no answer.
            if (state?.productNews && state.productNews.source !== "enrolled" && source !== "settings") {
                return null;
            }
            if (choice === "no" && state?.productNews?.choice === "no") {
                return null;
            }
            const user = yield* liveUser(userId);
            if (!(yield* newsAvailable) || !user || user.isAnonymous || (choice === "yes" && !user.emailVerified)) {
                return yield* dieAsConvexError({ message: "Product news unavailable" });
            }
            const at = Math.max(yield* Clock.currentTimeMillis, state?.productNews?.at ?? 0);
            yield* saveState(userId, state, {
                productNews: { choice, countryCode: countryCode?.toUpperCase() ?? null, source, at },
            });
            yield* queueNews(userId);
            yield* refreshPreviousOwners(user.email, userId);
            return null;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

// Turns news on for accounts from before the switch existed, where a new account starts with it on. Run by hand.
const enrollNews = FunctionImpl.make(
    spec,
    "enrollNews",
    Effect.fn("Mail.enrollNews")(function* enrollNews({ people }) {
        const now = yield* Clock.currentTimeMillis;
        const available = yield* newsAvailable;
        let enrolled = 0;
        for (const { countryCode, language, userId } of people) {
            const state = yield* stateOf(userId);
            const user = yield* liveUser(userId);
            if (
                !available ||
                !productNewsOnByDefault(countryCode) ||
                state?.productNews ||
                !user?.emailVerified ||
                user.isAnonymous ||
                now - Math.max(user.createdAt, state?.welcomedAt ?? 0) < NEW_ACCOUNT_MS
            ) {
                continue;
            }
            yield* saveState(userId, state, {
                language,
                // Until the first send records it, so an unsubscribe from it still counts if the address changes first.
                newsOldEmail: user.email,
                productNews: { at: now, choice: "yes", countryCode: countryCode.toUpperCase(), source: "enrolled" },
            });
            yield* queueNews(userId);
            yield* refreshPreviousOwners(user.email, userId);
            enrolled += 1;
        }
        return { enrolled, skipped: people.length - enrolled };
    }, Effect.orDie)
);

// Nobody enrolled gave an answer of their own, so any unsubscribe on file outranks it, however old.
const answeredAt = ({ at, source }: NonNullable<MailState["productNews"]>) => (source === "enrolled" ? 0 : at);

// Only the link in an email adds to PostHog's opt-out list, so an entry newer than the yes is always the person's own.
const saveUnsubscribe = Effect.fn("Mail.saveUnsubscribe")(function* saveUnsubscribe(state: MailState, at: number) {
    if (state.productNews?.choice !== "yes" || at <= answeredAt(state.productNews)) {
        return;
    }
    if (
        yield* saveState(state.userId, state, {
            productNews: { at, choice: "no", source: "unsubscribe", countryCode: null },
        })
    ) {
        yield* queueNews(state.userId);
    }
});

const unsubscribe = FunctionImpl.make(
    spec,
    "unsubscribe",
    Effect.fn("Mail.unsubscribe")(function* unsubscribe({ entries }) {
        const table = (yield* DatabaseReader).table(mailState);
        for (const { email, at } of entries) {
            const current = yield* table.index("by_newsEmail", (q) => q.eq("newsEmail", email)).collect();
            const moved = yield* table.index("by_newsOldEmail", (q) => q.eq("newsOldEmail", email)).collect();
            for (const state of [...current, ...moved]) {
                yield* saveUnsubscribe(state, at);
            }
        }
        return null;
    }, Effect.orDie)
);

// Scheduled actions run at most once, so this is what recovers a failed, crashed or paused sync.
const resumeNews = FunctionImpl.make(
    spec,
    "resumeNews",
    Effect.fn("Mail.resumeNews")(function* resumeNews() {
        const now = yield* Clock.currentTimeMillis;
        const scheduler = yield* Scheduler;
        const table = (yield* DatabaseWriter).table(mailState);
        const due = yield* (yield* DatabaseReader)
            .table(mailState)
            .index("by_newsDueAt", (q) => q.gt("newsDueAt", 0).lte("newsDueAt", now))
            .take(RESUME_BATCH);
        let stuck = 0;
        for (const { _id, userId, newsFailingSince } of due) {
            // Back of the queue, so accounts that keep failing never hold up the rest.
            yield* table.patch(_id, { newsDueAt: now });
            // An account being deleted waits here, in case the deletion is abandoned.
            if (!(yield* liveUser(userId))) {
                continue;
            }
            yield* scheduler.runAfter(Duration.zero, refs.internal.mail.syncNews, { userId });
            stuck += (newsFailingSince ?? now) < now - STUCK_AFTER_MS ? 1 : 0;
        }
        return stuck;
    }, Effect.orDie)
);

// Reads the whole opt-out list, so an outage of any length loses nothing. It only holds people who used the link.
const reconcileNews = FunctionImpl.make(
    spec,
    "reconcileNews",
    Effect.fn("Mail.reconcileNews")(function* reconcileNews() {
        if (!(yield* newsAvailable)) {
            return null;
        }
        const { runMutation } = yield* MutationRunner;
        const stuck = yield* runMutation(refs.internal.mail.resumeNews, {});
        if (stuck > 0) {
            yield* captureBackendAlert("product_news_sync_stuck", { accounts: stuck });
        }
        for (let page = 1; ; page += 1) {
            const result = yield* optOutPage(page).pipe(
                Effect.catch((status) =>
                    captureBackendAlert("product_news_poll_failed", { status }).pipe(Effect.as(null))
                )
            );
            if (!result) {
                return null;
            }
            yield* runMutation(refs.internal.mail.unsubscribe, { entries: result.entries });
            if (!result.more) {
                return null;
            }
        }
    }, Effect.orDie)
);

const emailChanged = FunctionImpl.make(
    spec,
    "emailChanged",
    Effect.fn("Mail.emailChanged")(function* emailChanged({ userId }) {
        yield* refreshContact(userId);
        return null;
    }, Effect.orDie)
);

const startNews = FunctionImpl.make(
    spec,
    "startNews",
    Effect.fn("Mail.startNews")(function* startNews({ userId }) {
        const now = yield* Clock.currentTimeMillis;
        const state = yield* stateOf(userId);
        const user = yield* liveUser(userId);
        if (
            !state?.productNews ||
            !user ||
            state.newsDueAt === undefined ||
            state.newsDueAt > now ||
            (state.newsLeaseUntil ?? 0) > now
        ) {
            return null;
        }
        let contact = null;
        if (state.productNews.choice === "yes" && !user.isAnonymous && user.emailVerified) {
            const plan: "free" | "pro" = (yield* isPro(yield* MutationCtx, userId)) ? "pro" : "free";
            contact = { email: user.email, language: state.language, plan };
        }
        const table = (yield* DatabaseWriter).table(mailState);
        const settled = state.newsStage === "settled";
        // The daily check, for a plan that lapsed or an address that changed without telling us.
        if (settled && contact?.plan === state.newsPlan && (!contact || contact.email === state.newsEmail)) {
            yield* table.patch(state._id, {
                newsDueAt: state.productNews.choice === "yes" ? now + RECHECK_MS : undefined,
            });
            return null;
        }
        const lease = now + LEASE_MS;
        yield* table.patch(state._id, {
            newsLeaseUntil: lease,
            newsPlan: contact?.plan,
            ...(settled && { newsStage: "send" as const }),
        });
        return {
            choiceAt: answeredAt(state.productNews),
            contact,
            earlier: [state.newsEmail, state.newsOldEmail].filter((email) => email !== undefined),
            lease,
            revision: state.newsRevision ?? 0,
            sentBefore: state.newsEmail !== undefined,
        };
    }, Effect.orDie)
);

// Runs before the address leaves, so a later no or unsubscribe finds it even if this run dies or times out.
const claimNewsEmail = FunctionImpl.make(
    spec,
    "claimNewsEmail",
    Effect.fn("Mail.claimNewsEmail")(function* claimNewsEmail({ userId, revision, email, optedOutAt }) {
        const state = yield* stateOf(userId);
        if (!state || state.newsRevision !== revision) {
            return false;
        }
        const table = (yield* DatabaseWriter).table(mailState);
        const before = yield* (yield* DatabaseReader)
            .table(mailState)
            .index("by_newsOldEmail", (q) => q.eq("newsOldEmail", email))
            .collect();
        // This run lifts the opt-out next, so it has to count for whoever had the address before.
        if (optedOutAt !== null) {
            for (const owner of [...before, ...(yield* publishing(email, userId))]) {
                yield* owner.userId === userId ? Effect.void : saveUnsubscribe(owner, optedOutAt);
            }
        }
        for (const owner of before) {
            // The address is theirs now, so an unsubscribe from it no longer speaks for whoever had it before.
            yield* table.patch(owner._id, { newsOldEmail: undefined });
        }
        if (state.newsEmail === undefined || state.newsEmail === email) {
            return yield* saveState(userId, state, { newsEmail: email });
        }
        const taken = (yield* publishing(state.newsEmail, userId)).length > 0;
        return yield* saveState(userId, state, {
            newsEmail: email,
            newsOldEmail: taken ? undefined : state.newsEmail,
        });
    }, Effect.orDie)
);

const newsUnsubscribed = FunctionImpl.make(
    spec,
    "newsUnsubscribed",
    Effect.fn("Mail.newsUnsubscribed")(function* newsUnsubscribed({ userId, at }) {
        const state = yield* stateOf(userId);
        if (state) {
            yield* saveUnsubscribe(state, at);
        }
        return null;
    }, Effect.orDie)
);

const finishNews = FunctionImpl.make(
    spec,
    "finishNews",
    Effect.fn("Mail.finishNews")(function* finishNews({ userId, revision, lease, done }) {
        const state = yield* stateOf(userId);
        if (!state || state.newsLeaseUntil !== lease) {
            return null;
        }
        const now = yield* Clock.currentTimeMillis;
        const table = (yield* DatabaseWriter).table(mailState);
        yield* table.patch(state._id, {
            newsFailingSince: done ? undefined : (state.newsFailingSince ?? now),
            newsLeaseUntil: undefined,
        });
        if (state.newsRevision !== revision) {
            yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.mail.syncNews, { userId });
        } else if (done && state.newsStage === "send") {
            yield* table.patch(state._id, { newsDueAt: now + CONFIRM_MS, newsStage: "confirm" });
        } else if (done && state.productNews?.choice === "yes") {
            // Even if the address is unverified for now: emails already sent still carry it in their unsubscribe link.
            yield* table.patch(state._id, { newsDueAt: now + RECHECK_MS, newsStage: "settled" });
        } else if (done) {
            yield* table.patch(state._id, {
                newsDueAt: undefined,
                newsEmail: undefined,
                newsOldEmail: undefined,
                newsStage: "settled",
            });
        }
        return null;
    }, Effect.orDie)
);

const syncNews = FunctionImpl.make(
    spec,
    "syncNews",
    Effect.fn("Mail.syncNews")(function* syncNews({ userId }) {
        const { runMutation } = yield* MutationRunner;
        const start = yield* runMutation(refs.internal.mail.startNews, { userId });
        if (!start) {
            return null;
        }
        const { choiceAt, contact, earlier, lease, revision, sentBefore } = start;

        // Null means the choice changed underneath. Finishing with an old revision starts the next run.
        const publish = Effect.fn("Mail.publishNews")(function* publishNews(to: NonNullable<typeof contact>) {
            const optedOut = yield* optOutAt(to.email);
            let latest = optedOut ?? 0;
            for (const email of earlier) {
                latest = email === to.email ? latest : Math.max(latest, (yield* optOutAt(email)) ?? 0);
            }
            if (latest > choiceAt) {
                yield* runMutation(refs.internal.mail.newsUnsubscribed, { userId, at: latest }).pipe(Effect.orDie);
                return null;
            }
            const claimed = yield* runMutation(refs.internal.mail.claimNewsEmail, {
                userId,
                revision,
                email: to.email,
                optedOutAt: optedOut,
            }).pipe(Effect.orDie);
            if (!claimed) {
                return null;
            }
            const lifted = optedOut === null ? 200 : yield* liftOptOut(to.email);
            return lifted === 200 ? yield* writeNewsProperties(userId, to) : lifted;
        });

        let sync: Effect.Effect<number | null, number, Effect.Services<ReturnType<typeof publish>>> = Effect.succeed(
            200
        );
        if (contact) {
            sync = publish(contact);
        } else if (sentBefore) {
            sync = writeNewsProperties(userId, null);
        }
        const status = yield* sync.pipe(
            Effect.catch((failed) => Effect.succeed(failed)),
            // Ends before the lease does, so two runs never write at once.
            Effect.timeoutOption(Duration.millis(LEASE_MS / 2)),
            Effect.map(Option.getOrElse(() => 503))
        );
        if (status !== 200 && status !== null) {
            yield* Console.error("[posthog] product news update failed", status);
        }
        return yield* runMutation(refs.internal.mail.finishNews, {
            userId,
            revision,
            lease,
            done: status === 200,
        });
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(productNews),
    Layer.provide(setProductNews),
    Layer.provide(enrollNews),
    Layer.provide(unsubscribe),
    Layer.provide(emailChanged),
    Layer.provide(resumeNews),
    Layer.provide(reconcileNews),
    Layer.provide(startNews),
    Layer.provide(claimNewsEmail),
    Layer.provide(newsUnsubscribed),
    Layer.provide(finishNews),
    Layer.provide(syncNews),
    Layer.provide(claimWelcome),
    Layer.provide(rememberLanguage),
    Layer.provide(welcomeRecipient),
    Layer.provide(claimPro),
    Layer.provide(recipient),
    GroupImpl.finalize
);
