import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { transactionFields } from "./syncTables";

export const RECURRING_KEY = "recurring";

/** A paused carrier's own row, kept here because a tombstoned row never reaches the web again. */
const Seed = Schema.Struct({ ...transactionFields, localId: Schema.String });

const Pause = Schema.Struct({
    fromId: Schema.String,
    resumes: Schema.NullOr(Schema.String),
    seed: Seed,
    since: Schema.String,
    toId: Schema.NullOr(Schema.String),
});

const RecurringBook = Schema.Struct({
    dismissed: Schema.Array(Schema.String),
    paused: Schema.Array(Pause),
});

export type Seed = typeof Seed.Type;
export type Pause = typeof Pause.Type;
export type RecurringBook = typeof RecurringBook.Type;

export const EMPTY_RECURRING: RecurringBook = { dismissed: [], paused: [] };

const RecurringBookJson = Schema.fromJsonString(RecurringBook);
const decodeBook = Schema.decodeUnknownOption(RecurringBookJson);
export const encodeRecurringBook = Schema.encodeSync(RecurringBookJson);

export const recurringBookOf = (raw: string | null | undefined): RecurringBook =>
    raw ? Option.getOrElse(decodeBook(raw), () => EMPTY_RECURRING) : EMPTY_RECURRING;

export const seedOf = (doc: Omit<Seed, "accountId"> & { accountId?: string | null | undefined }): Seed => ({
    accountId: doc.accountId ?? null,
    amount: doc.amount,
    amountUsd: doc.amountUsd,
    categoryId: doc.categoryId,
    currency: doc.currency,
    customColor: doc.customColor,
    date: doc.date,
    day: doc.day,
    details: doc.details,
    emoji: doc.emoji,
    exchangeRate: doc.exchangeRate,
    exchangeRateType: doc.exchangeRateType,
    icon: doc.icon,
    imageColor: doc.imageColor,
    imageKey: doc.imageKey,
    income: doc.income,
    localId: doc.localId,
    month: doc.month,
    note: doc.note,
    onceRecurring: doc.onceRecurring,
    recurringAnchorDay: doc.recurringAnchorDay ?? null,
    recurringCoefficient: doc.recurringCoefficient,
    recurringEndDate: doc.recurringEndDate,
    recurringType: doc.recurringType,
});

/** The pauses still holding a chain back; a dated one ends on its own once its day comes. */
export const activePauses = (book: RecurringBook, today: string) =>
    book.paused.filter((pause) => pause.resumes === null || pause.resumes > today);

/**
 * A pause that was stopped: already over and without a charge, so the web passes over it and only MCP lists it. The
 * day is fixed because a move to a zone further west would put a recent one ahead again.
 */
export const stoppedPause = (pause: Pause): Pause => ({ ...pause, resumes: "1970-01-01", toId: null });

export const stoppedPauses = (book: RecurringBook) =>
    book.paused.filter((pause) => pause.resumes !== null && pause.toId === null);

/** The book with this chain's pause replaced, or taken out when `pause` is null. */
export const withPause = (book: RecurringBook, fromId: string, pause: Pause | null): RecurringBook => ({
    ...book,
    paused: [...book.paused.filter((each) => each.fromId !== fromId), ...(pause ? [pause] : [])],
});
