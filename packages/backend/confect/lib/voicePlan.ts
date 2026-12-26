import { clampDate, draftCurrency, pickKnown, trimTo } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import { MAX_STEPS } from "./voiceDraft";
import type { EntryChange, EntryFind, PlanStep, VoiceDraft } from "./voiceDraft";
import { MONEY_RULES, moneyFields, normalizeMoneyStep } from "./voiceMoneySteps";
import type { QuestionPeriod } from "./voiceQuestion";
import { normalizeSetupStep, SETUP_RULES, setupFields } from "./voiceSetupSteps";
import {
    amountOf,
    everyCategory,
    isEntryStep,
    isMoneyStep,
    isReadable,
    isSetupStep,
    known,
    name,
    pairs,
    periodOf,
    recurrenceOf,
    saidIn,
} from "./voiceStep";
import type { EntryStepOutput, SetField, StepOutput } from "./voiceStep";

export { MAX_STEPS } from "./voiceDraft";

export const PLAN_RULES = [
    'plan is set, with found false and miss null, when the latest transcript asks for two or more things at once, for any of the things listed below that are always a plan, or to change or delete something already saved in the ledger ("change yesterday\'s taxi to 12", "delete my last expense", "move every Uber to Transport"); otherwise leave it out. One new transaction alone is never a plan, and changing the unsaved draft is a correction, not a plan. Questions are never part of a plan.',
    `A plan has one step for each thing, in the order said, ${MAX_STEPS} at most. find and set are lists of field and value, only for what the person said. An amount is a plain number ("12.5"), a date YYYY-MM-DD, a recurrence the count and unit ("1 month").`,
    'In a step, do is "add" for a new transaction, "edit" to change saved ones and "delete" to remove them. kind is "expense", "income" or "transfer", or "entry" when a saved one could be any of them.',
    'For add, set describes the new transaction by the rules above, with its own amount, merchant, categoryName, date and account; a transfer goes from accountName to toAccountName. find is empty and pick is "one". When any of the new transactions lacks its amount, leave plan out and set miss "amount".',
    'For edit and delete, find says which saved ones they mean: matching is a merchant, person or thing, categoryName a name from categoryTree, amount what it costs now, accountName the account it is on, and period the days it was on: a unit and an offset for a calendar period ("month 0" is this month, "month -1" the last one, "day -1" yesterday, "week 0" this week), or two dates for anything else ("2026-08-05 2026-08-20"). pick is "last" for the most recent one, "all" when they mean every one that fits, and "one" otherwise. For edit, set holds only the new values; for delete, it is empty.',
    ...MONEY_RULES,
    ...SETUP_RULES,
    'planned, when present, is a plan they were shown and have not saved. When the latest transcript changes part of it, takes something out or adds to it ("lunch was 12", "not the taxi", "and 5 for coffee"), the correction is to the plan and never to a draft: found is false, correction true, and plan holds every step that is left, with that change. Otherwise ignore it and leave correction false.',
];

function normalizeFind({ find, kind, pick }: EntryStepOutput, context: LedgerContext): EntryFind | null {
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
export function addedFields({ set }: EntryStepOutput) {
    // Those two are for new accounts. Here they would tell a transaction apart from itself said again without them.
    const { amount, brand: _brand, domain: _domain, recurrence, ...said } = saidIn(set);
    return { ...said, amount: amountOf(amount), recurrence: recurrenceOf(recurrence) };
}

/** Null when any step cannot be told: carrying out the rest would leave something the person asked for undone. */
export function normalizePlan(
    steps: readonly StepOutput[],
    context: LedgerContext,
    draftOf: (step: EntryStepOutput) => VoiceDraft | null
): PlanStep[] | null {
    const plan: PlanStep[] = [];
    for (const step of steps) {
        if (!isEntryStep(step)) {
            const other = isSetupStep(step) ? normalizeSetupStep(step, context) : null;
            const read = isMoneyStep(step) ? normalizeMoneyStep(step, context) : other;
            if (read === null) {
                return null;
            }
            plan.push(read);
            continue;
        }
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
        if (step.do === "account" || step.do === "category" || step.do === "setting") {
            return setupFields(step);
        }
        if (step.do !== "edit" && step.do !== "delete") {
            return moneyFields(step);
        }
        const { kind, period, pick, ...named } = step.find;
        const find = pairs({ ...named, period: periodText(period) });
        return { do: step.do, find, kind, pick, set: step.do === "edit" ? pairs(step.set) : [] };
    });
}
