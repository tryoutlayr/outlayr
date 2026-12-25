import { countBucket } from "@outlayr/money/count-bucket";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { count, isNull } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { isAvailableAsync, requestReview } from "expo-store-review";
import { AppState } from "react-native";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { posthog } from "@/lib/posthog";

const ASKED_AT_KEY = "outlayr.review-asked-at";
const FIRST_SAVE_KEY = "outlayr.review-first-save-at";
const MIN_ENTRIES = 3;
const BUSY_ENTRIES = 10;
const RETURN_MS = 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;
const LIMIT_QUIET_MS = DAY_MS;
const asking = Semaphore.makeUnsafe(1);
let requestedThisSession = false;

export const reviewRequestedThisSession = () => requestedThisSession;

const ReviewPromptOperation = Schema.Literals(["asked-at", "first-save", "ledger", "store"]);

export class ReviewPromptError extends Schema.TaggedError<ReviewPromptError>()("ReviewPromptError", {
    cause: Schema.Defect(),
    operation: ReviewPromptOperation,
}) {
    override get message(): string {
        return `Review prompt ${this.operation} failed`;
    }
}

const attempt = <A>(operation: typeof ReviewPromptOperation.Type, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new ReviewPromptError({ cause, operation }), try: run });

const parseAskList = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.Finite)));
const parseTime = Schema.decodeUnknownOption(Schema.FiniteFromString);

// Apple shows the review sheet at most three times in 365 days.
const mayAsk = (asks: readonly number[], now: number): boolean => {
    const recent = asks.filter((at) => now - at < YEAR_MS);
    if (recent.length === 0) {
        return true;
    }
    if (recent.length > 2) {
        return false;
    }
    const gap = recent.length === 1 ? 30 * DAY_MS : 90 * DAY_MS;
    return now - Math.max(...recent) >= gap;
};

const history = (stored: string | null): readonly number[] | null => {
    if (stored === null) {
        return [];
    }
    const list = parseAskList(stored);
    if (Option.isSome(list)) {
        return list.value;
    }
    const single = parseTime(stored);
    return Option.isSome(single) ? [single.value] : null;
};

const liveEntries = Effect.fn("ReviewPrompt.liveEntries")(function* liveEntries(db: Database) {
    const [ledger] = yield* attempt("ledger", () =>
        db.select({ entries: count() }).from(transactions).where(isNull(transactions.deletedAt))
    );
    return ledger?.entries ?? 0;
});

// Entry dates can't show a return visit: a backfill or an import spreads one sitting over many days.
const cameBack = Effect.fn("ReviewPrompt.cameBack")(function* cameBack(now: number) {
    const stored = yield* attempt("first-save", () => AsyncStorage.getItem(FIRST_SAVE_KEY));
    const firstSave = stored === null ? Option.none() : parseTime(stored);
    if (Option.isNone(firstSave)) {
        yield* attempt("first-save", () => AsyncStorage.setItem(FIRST_SAVE_KEY, String(now)));
        return false;
    }
    return now - firstSave.value >= RETURN_MS;
});

const ask = Effect.fn("ReviewPrompt.ask")(function* ask(db: Database) {
    if (AppState.currentState !== "active") {
        return;
    }
    const now = yield* Clock.currentTimeMillis;
    const stored = yield* attempt("asked-at", () => AsyncStorage.getItem(ASKED_AT_KEY));
    const asks = history(stored);
    if (asks === null) {
        return yield* new ReviewPromptError({ cause: new Error("Corrupt ask history"), operation: "asked-at" });
    }
    if (!mayAsk(asks, now)) {
        return;
    }
    const returned = asks.length > 0 || (yield* cameBack(now));
    const entries = yield* liveEntries(db);
    if (entries < (returned ? MIN_ENTRIES : BUSY_ENTRIES) || !(yield* attempt("store", isAvailableAsync))) {
        return;
    }
    // Read last: a paywall can open while the checks above wait.
    if (now - (yield* Meta.get(db, "limitHitAt")) < LIMIT_QUIET_MS) {
        return;
    }
    yield* attempt("store", requestReview);
    requestedThisSession = true;
    const recent = asks.filter((at) => now - at < YEAR_MS);
    posthog?.capture("review_prompt_requested", { ask: recent.length + 1, entries: countBucket(entries) });
    yield* attempt("asked-at", () => AsyncStorage.setItem(ASKED_AT_KEY, JSON.stringify([...recent, now])));
});

export const askForReview = (db: Database) => asking.withPermits(1)(ask(db));

export const askForReviewIfPending = Effect.fn("ReviewPrompt.askIfPending")(function* askForReviewIfPending(
    db: Database
) {
    if (AppState.currentState !== "active" || !(yield* Meta.get(db, "reviewPending"))) {
        return;
    }
    // Cleared only after the ask so the monthly recap offer never opens over the review sheet.
    const asked = yield* Effect.exit(ask(db));
    yield* Meta.set(db, "reviewPending", false);
    return yield* asked;
}, asking.withPermits(1));
