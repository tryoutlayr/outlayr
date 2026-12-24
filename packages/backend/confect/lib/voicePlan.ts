import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { clampDate, draftCurrency, MAX_NAME_LENGTH, pickKnown, trimTo } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import { MAX_AMOUNT } from "./sanitizeLimits";
import { ENTRY_KINDS, ENTRY_PICKS, RecurrenceUnit } from "./voiceDraft";
import type { EntryChange, EntryFind, PlanStep, VoiceDraft, VoiceRecurrence } from "./voiceDraft";
import { normalizePeriod } from "./voiceQuestion";
import type { QuestionPeriod } from "./voiceQuestion";

export const MAX_STEPS = 20;

const FIND_FIELDS = ["accountName", "amount", "categoryName", "matching", "period"] as const;

const SET_FIELDS = [
    "accountName",
    "amount",
    "categoryName",
    "currency",
    "date",
    "details",
    "merchant",
    "recurrence",
    "toAccountName",
] as const;

/**
 * Pairs, not one optional key per field: the provider compiles the whole answer into a grammar and refuses it once it
 * holds too many of those.
 */
export const StepOutput = Schema.Struct({
    do: Schema.Literals(["add", "edit", "delete"]),
    kind: Schema.Literals(ENTRY_KINDS),
    pick: Schema.Literals(ENTRY_PICKS),
    find: Schema.Array(Schema.Struct({ field: Schema.Literals(FIND_FIELDS), value: Schema.String })),
    set: Schema.Array(Schema.Struct({ field: Schema.Literals(SET_FIELDS), value: Schema.String })),
});

export type StepOutput = typeof StepOutput.Type;

type SetField = (typeof SET_FIELDS)[number];

type Said<Field extends string> = Partial<Record<Field, string>>;

/** A field said twice, or with nothing in it, was not understood. */
const isReadable = (pairs: readonly { field: string; value: string }[]) =>
    new Set(pairs.map(({ field }) => field)).size === pairs.length && pairs.every(({ value }) => value.trim() !== "");

const saidIn = <Field extends string>(pairs: readonly { field: Field; value: string }[]) =>
    // SAFETY: the keys come from `Field` alone, which `fromEntries` widens to string.
    Object.fromEntries(
        pairs.filter(({ value }) => value.trim() !== "").map(({ field, value }) => [field, value])
    ) as Said<Field>;

export const PLAN_RULES = [
    'plan is set, with found false and miss null, when the latest transcript asks for two or more things at once, or to change or delete something already saved in the ledger ("change yesterday\'s taxi to 12", "delete my last expense", "move every Uber to Transport"); otherwise leave it out. One new transaction alone is never a plan, and changing the unsaved draft is a correction, not a plan. Questions are never part of a plan.',
    `A plan has one step for each thing, in the order said, ${MAX_STEPS} at most. find and set are lists of field and value, only for what the person said. An amount is a plain number ("12.5"), a date YYYY-MM-DD, a recurrence the count and unit ("1 month").`,
    'In a step, do is "add" for a new transaction, "edit" to change saved ones and "delete" to remove them. kind is "expense", "income" or "transfer", or "entry" when a saved one could be any of them.',
    'For add, set describes the new transaction by the rules above, with its own amount, merchant, categoryName, date and account; a transfer goes from accountName to toAccountName. find is empty and pick is "one". When any of the new transactions lacks its amount, leave plan out and set miss "amount".',
    'For edit and delete, find says which saved ones they mean: matching is a merchant, person or thing, categoryName a name from categoryTree, amount what it costs now, accountName the account it is on, and period the days it was on: a unit and an offset for a calendar period ("month 0" is this month, "month -1" the last one, "day -1" yesterday, "week 0" this week), or two dates for anything else ("2026-08-05 2026-08-20"). pick is "last" for the most recent one, "all" when they mean every one that fits, and "one" otherwise. For edit, set holds only the new values; for delete, it is empty.',
    'planned, when present, is a plan they were shown and have not saved. When the latest transcript changes part of it, takes something out or adds to it ("lunch was 12", "not the taxi", "and 5 for coffee"), the correction is to the plan and never to a draft: found is false, correction true, and plan holds every step that is left, with that change. Otherwise ignore it and leave correction false.',
];

const name = (value: string | undefined) => trimTo(value, MAX_NAME_LENGTH);

const known = (value: string | undefined, names: readonly string[], loose = false) =>
    pickKnown(value ?? null, names, { loose }) ?? name(value);

function amountOf(value: string | undefined): number | null {
    const amount = Number(value ?? Number.NaN);
    return amount > 0 && amount <= MAX_AMOUNT ? amount : null;
}

const CALENDAR_PERIOD = /^(day|week|month|year) (-?\d{1,3})$/u;
const DAY_RANGE = /^(\S+) (\S+)$/u;
const RECURRENCE = /^(\d{1,2}) (day|week|month|year)s?$/u;

const unitOf = Schema.decodeUnknownOption(RecurrenceUnit);

function periodOf(value: string | undefined, today: string): QuestionPeriod | null {
    const none = { from: "", offset: 0, to: "", unit: "none" as const };
    const [, spoken, offset] = CALENDAR_PERIOD.exec(value ?? "") ?? [];
    const unit = Option.getOrNull(unitOf(spoken));
    if (unit !== null) {
        const period = normalizePeriod({ ...none, offset: Number(offset), unit }, today);
        // Past its limits a question shows the nearest period it can. A change must not reach another one's entries.
        return period?.kind === "calendar" && period.offset === Number(offset) ? period : null;
    }
    const [, from = "", to = ""] = DAY_RANGE.exec(value ?? "") ?? [];
    return normalizePeriod({ ...none, from, to }, today);
}

function recurrenceOf(value: string | undefined): VoiceRecurrence | null {
    const [, every, spoken] = RECURRENCE.exec(value ?? "") ?? [];
    const unit = Option.getOrNull(unitOf(spoken));
    return unit === null ? null : { every: Number(every), unit };
}

const everyCategory = ({ categoryTree }: LedgerContext) =>
    categoryTree.flatMap((branch) => [branch.name, ...branch.children]);

function normalizeFind({ find, kind, pick }: StepOutput, context: LedgerContext): EntryFind | null {
    if (!isReadable(find)) {
        return null;
    }
    const said = saidIn(find);
    const accountName = known(said.accountName, context.accounts, true);
    const amount = amountOf(said.amount);
    const filed = pickKnown(said.categoryName ?? null, everyCategory(context));
    // Alone, a category this ledger lacks was a word for the thing bought. Beside other limits it stays one, so the
    // phone can say there is none instead of reaching past it.
    const wordFor = filed === null && said.matching === undefined ? name(said.categoryName) : null;
    const matching = name(said.matching) ?? wordFor;
    const categoryName = filed ?? (wordFor === null ? name(said.categoryName) : null);
    const period = periodOf(said.period, context.today);
    // Dropping a limit that cannot be read would reach entries the person never meant.
    if ((said.amount !== undefined && amount === null) || (said.period !== undefined && period === null)) {
        return null;
    }
    // "Delete everything" names nothing, and erasing the ledger has its own screen.
    const named = [accountName, amount, categoryName, matching, period].some((value) => value !== null);
    return named || pick === "last" ? { accountName, amount, categoryName, kind, matching, period, pick } : null;
}

const MAX_DAYS_BACK = 366;
const MAX_DETAILS_LENGTH = 200;

function normalizeSet(set: StepOutput["set"], context: LedgerContext): EntryChange | null {
    const said = saidIn(set);
    const { currency, unresolved } = draftCurrency(said.currency ?? null, context.currency);
    const amount = amountOf(said.amount);
    const date = said.date === undefined ? null : clampDate(said.date, context.today, MAX_DAYS_BACK, 1);
    if (
        unresolved ||
        !isReadable(set) ||
        date !== (said.date ?? null) ||
        (said.amount !== undefined && amount === null)
    ) {
        return null;
    }
    const change: EntryChange = {
        accountName: known(said.accountName, context.accounts, true),
        amount,
        categoryName: known(said.categoryName, everyCategory(context)),
        // The ledger's own currency still has to be said: the entry may be in another.
        currency: currency ?? (said.currency === undefined ? null : context.currency),
        date,
        details: trimTo(said.details, MAX_DETAILS_LENGTH),
        merchant: name(said.merchant),
    };
    return Object.values(change).some((value) => value !== null) ? change : null;
}

/** What a new transaction says, in the values the checks for one said alone take. */
export function addedFields({ set }: StepOutput) {
    const { amount, recurrence, ...said } = saidIn(set);
    return { ...said, amount: amountOf(amount), recurrence: recurrenceOf(recurrence) };
}

/** Null when any step cannot be told: carrying out the rest would leave something the person asked for undone. */
export function normalizePlan(
    steps: readonly StepOutput[],
    context: LedgerContext,
    draftOf: (step: StepOutput) => VoiceDraft | null
): PlanStep[] | null {
    const plan: PlanStep[] = [];
    for (const step of steps) {
        const find = step.do === "add" ? null : normalizeFind(step, context);
        const set = step.do === "edit" ? normalizeSet(step.set, context) : null;
        const draft = step.do === "add" ? draftOf(step) : null;
        if (draft !== null) {
            plan.push({ do: "add", draft });
        } else if (find !== null && step.do === "delete") {
            plan.push({ do: "delete", find });
        } else if (find !== null && set !== null) {
            plan.push({ do: "edit", find, set });
        } else {
            return null;
        }
    }
    return plan.length === 0 || plan.length > MAX_STEPS ? null : plan;
}

const pairs = <Field extends string>(fields: Record<Field, number | string | null>) =>
    Object.entries(fields)
        .filter(([, value]) => value !== null && value !== "")
        .map(([field, value]) => ({ field, value: String(value) }));

function draftKind(draft: VoiceDraft): StepOutput["kind"] {
    if (draft.kind === "transfer") {
        return "transfer";
    }
    return draft.income ? "income" : "expense";
}

function draftPairs(draft: VoiceDraft) {
    const { amount, currency, date, details } = draft;
    const base = { amount, currency, date, details };
    if (draft.kind === "transfer") {
        return pairs({ ...base, accountName: draft.fromAccountName, toAccountName: draft.toAccountName });
    }
    const { accountName, categoryName, merchant, recurrence } = draft;
    return pairs({
        ...base,
        accountName,
        categoryName,
        merchant,
        recurrence: recurrence && `${recurrence.every} ${recurrence.unit}`,
    } satisfies Partial<Record<SetField, number | string | null>>);
}

function periodText(period: QuestionPeriod | null): string | null {
    if (period === null) {
        return null;
    }
    return period.kind === "range" ? `${period.from} ${period.to}` : `${period.unit} ${period.offset}`;
}

/** The shape the model answers in, so a follow-up can copy what it keeps. */
export function planFields(plan: readonly PlanStep[]) {
    return plan.map((step) => {
        if (step.do === "add") {
            return { do: step.do, find: [], kind: draftKind(step.draft), pick: "one", set: draftPairs(step.draft) };
        }
        const { kind, period, pick, ...named } = step.find;
        const find = pairs({ ...named, period: periodText(period) });
        return { do: step.do, find, kind, pick, set: step.do === "edit" ? pairs(step.set) : [] };
    });
}
