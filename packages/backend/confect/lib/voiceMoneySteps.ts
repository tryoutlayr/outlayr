import { clampDate, draftCurrency, trimTo } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import { DEBT_VERBS } from "./voiceDraft";
import type { DebtVerb, MoneyStep, PayPattern, VoiceRecurrence } from "./voiceDraft";
import { amountOf, everyCategory, isReadable, known, name, pairs, recurrenceOf, saidIn } from "./voiceStep";
import type { MoneyStepOutput } from "./voiceStep";

export const MONEY_RULES = [
    'Some things are always a plan, even one alone. Each is a step with its own kind, do "add", pick "one", find empty and what was said in set:',
    'kind "budget" sets a limit on spending: amount is the new total, categoryName a name from categoryTree, left out when it is for all spending, and recurrence "1 week", "1 month" or "1 year" only when said. do is "delete" to take a budget away.',
    'kind "goal" is a savings goal: amount is the target, date the day to reach it, merchant its name, accountName the account that holds the savings. To change one, do is "edit", matching in find is its name now, and set holds only the new values: something named that is not a category and becomes an amount ("make the trip 2500") is this too. To remove one, do is "delete" and find names it.',
    'kind "lent", "borrowed", "gotPaidBack" or "paidBack" is money owed between the speaker and someone they know ("I lent Ana 50", "Ana paid me back 20", "I owe Pedro 30 for dinner" is borrowed): merchant is that someone, accountName the account the money left or reached. categoryName is only for something bought or sold on credit, when no money moved yet ("I owe Pedro 30 for dinner").',
    'kind "payment" pays a loan they have, or an installment of something bought ("I paid this month\'s car loan", "I paid the next Cashea installment"): merchant is the loan, store or purchase and accountName what it was paid from. It never needs an amount, since the app knows what is due: give it only when said. Paying a credit card is still a transfer.',
    'kind "payday" is pay that will keep arriving ("I get paid 1500 on the 15th and 30th"): amount is each pay, merchant who pays when said, date the next payday when said, days the days of the month ("15 30", with 31 for the last day) or a weekday in English ("friday"), and recurrence "1 week", "2 week" or "1 month". Pay that already arrived is an income.',
    'When any other of these steps lacks its amount, leave plan out and set miss "amount". A change by some amount ("raise it by 50") cannot be a step: set miss "unsupported".',
];

const MAX_DAYS_BACK = 366;
const MAX_DAYS_TO_GOAL = 50 * 366;
const MAX_DAYS_TO_PAYDAY = 366;
const MAX_DETAILS_LENGTH = 200;
const MAX_MONTH_DAY = 31;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const isDebt = (kind: MoneyStepOutput["kind"]): kind is DebtVerb => DEBT_VERBS.some((verb) => verb === kind);

const weekly = (every: number, weekday: number): PayPattern | null =>
    every > 2 ? null : { kind: every === 2 ? "fortnightly" : "weekly", weekday };

/** Null when the days cannot be told, which is not the same as none being said. */
function patternOf(
    days: string | undefined,
    recurrence: VoiceRecurrence | null,
    date: string | null
): { pattern: PayPattern | null } | null {
    const every = recurrence?.every ?? 1;
    const unit = recurrence?.unit ?? null;
    const weekday = WEEKDAYS.indexOf(days?.trim().toLowerCase() ?? "");
    if (weekday !== -1) {
        const pattern = unit === null || unit === "week" ? weekly(every, weekday) : null;
        return pattern && { pattern };
    }
    const spoken =
        days
            ?.trim()
            .split(/[\s,]+/u)
            .map(Number) ?? [];
    // Twice a month is often said as every two weeks. One day of the month never is.
    const fits = unit === null || (unit === "month" ? every === 1 : unit === "week" && spoken.length !== 1);
    if (!fits) {
        return null;
    }
    if (spoken.length > 2 || spoken.some((day) => !(Number.isInteger(day) && day >= 1 && day <= MAX_MONTH_DAY))) {
        return null;
    }
    const [first, second] = spoken.toSorted((a, b) => a - b);
    if (first !== undefined) {
        return second === undefined || second === first
            ? { pattern: { day: first, kind: "monthly" } }
            : { pattern: { first, kind: "twice", second } };
    }
    if (date === null || recurrence === null) {
        return { pattern: null };
    }
    const next = new Date(`${date}T12:00:00Z`);
    if (unit === "month") {
        return { pattern: { day: next.getUTCDate(), kind: "monthly" } };
    }
    const pattern = weekly(every, next.getUTCDay());
    return pattern && { pattern };
}

/** The values of a step, read once for every kind. Null when any of them cannot be told. */
function readStep({ do: how, find, set }: MoneyStepOutput, context: LedgerContext) {
    const said = { ...saidIn(find), ...saidIn(set) };
    const { currency, unresolved } = draftCurrency(said.currency ?? null, context.currency);
    const amount = amountOf(said.amount);
    const recurrence = recurrenceOf(said.recurrence);
    const lost = [
        [said.amount, amount],
        [said.recurrence, recurrence],
    ].some(([spoken, read]) => spoken !== undefined && read === null);
    if (!(isReadable(find) && isReadable(set)) || unresolved || lost || how === "archive") {
        return null;
    }
    return {
        accountName: known(said.accountName, context.accounts, true),
        amount,
        categoryName: known(said.categoryName, everyCategory(context)),
        // The ledger's own currency still has to be said: the account may be in another.
        currency: currency ?? (said.currency === undefined ? null : context.currency),
        days: said.days,
        details: trimTo(said.details, MAX_DETAILS_LENGTH),
        how,
        matching: name(said.matching),
        merchant: name(said.merchant),
        recurrence,
        /** Undefined when a date was said and cannot be one. */
        dateWithin: (back: number, ahead: number): string | null | undefined => {
            if (said.date === undefined) {
                return null;
            }
            return clampDate(said.date, context.today, back, ahead) === said.date ? said.date : undefined;
        },
    };
}

type Read = NonNullable<ReturnType<typeof readStep>>;

function budgetStep(read: Read): MoneyStep | null {
    const { accountName, amount, currency, how, matching, merchant, recurrence } = read;
    const every = recurrence?.every ?? 1;
    // Without the name it was given, this would be the limit on all spending.
    const categoryName = read.categoryName ?? matching ?? merchant;
    return (how === "delete") === (amount === null) && every === 1 && accountName === null
        ? { amount, categoryName, currency, do: "budget", unit: recurrence?.unit ?? null }
        : null;
}

function goalStep(read: Read): MoneyStep | null {
    const { accountName, amount, currency, how, matching, merchant } = read;
    const date = read.dateWithin(0, MAX_DAYS_TO_GOAL);
    if (date === undefined) {
        return null;
    }
    const goal = { accountName, amount, currency, date, do: "goal", how } as const;
    if (how === "add") {
        return amount === null ? null : { ...goal, matching: null, name: merchant ?? matching };
    }
    // Without a name to look for, the one said is the goal itself and not a new name for it.
    const renamed = matching === null ? null : merchant;
    const changes = [amount, date, renamed].some((value) => value !== null);
    return how === "edit" && !changes ? null : { ...goal, matching: matching ?? merchant, name: renamed };
}

function paydayStep(read: Read): MoneyStep | null {
    const { accountName, amount, currency, days, merchant, recurrence } = read;
    const date = read.dateWithin(0, MAX_DAYS_TO_PAYDAY);
    if (date === undefined || amount === null) {
        return null;
    }
    const told = patternOf(days, recurrence, date);
    return told && { accountName, amount, currency, date, do: "payday", name: merchant, pattern: told.pattern };
}

/** Null when any of it cannot be told, so the rest is not carried out without it. */
export function normalizeMoneyStep(step: MoneyStepOutput, context: LedgerContext): MoneyStep | null {
    const { kind } = step;
    const read = readStep(step, context);
    if (read === null) {
        return null;
    }
    if (kind === "budget") {
        return budgetStep(read);
    }
    if (kind === "goal") {
        return goalStep(read);
    }
    // What was owed, paid or due is an entry once saved, and is changed or deleted as one.
    if (read.how !== "add") {
        return null;
    }
    if (kind === "payday") {
        return paydayStep(read);
    }
    const { accountName, amount, categoryName, currency, details, matching, merchant } = read;
    const said = read.dateWithin(MAX_DAYS_BACK, 0);
    if (said === undefined) {
        return null;
    }
    const base = { accountName, currency, date: said ?? context.today };
    if (!isDebt(kind)) {
        return { ...base, amount, do: "payment", matching: merchant ?? matching };
    }
    return amount === null || merchant === null
        ? null
        : { ...base, amount, categoryName, details, do: "debt", person: merchant, verb: kind };
}

const daysOf = (pattern: PayPattern | null): string | null => {
    if (pattern === null) {
        return null;
    }
    if (pattern.kind === "monthly") {
        return String(pattern.day);
    }
    return pattern.kind === "twice" ? `${pattern.first} ${pattern.second}` : (WEEKDAYS[pattern.weekday] ?? null);
};

/** The step as the model answers it, so a follow-up can copy what it keeps. */
export function moneyFields(step: MoneyStep) {
    const base = { do: "add", find: [], pick: "one" };
    switch (step.do) {
        case "budget": {
            const { amount, categoryName, currency, unit } = step;
            const set = pairs({ amount, categoryName, currency, recurrence: unit && `1 ${unit}` });
            return { ...base, do: amount === null ? "delete" : "add", kind: "budget", set };
        }
        case "debt": {
            const { accountName, amount, categoryName, currency, date, details, person, verb } = step;
            const set = pairs({ accountName, amount, categoryName, currency, date, details, merchant: person });
            return { ...base, kind: verb, set };
        }
        case "goal": {
            const { accountName, amount, currency, date, how, matching, name: merchant } = step;
            const set = pairs({ accountName, amount, currency, date, merchant });
            return { ...base, do: how, find: pairs({ matching }), kind: "goal", set };
        }
        case "payday": {
            const { accountName, amount, currency, date, name: merchant, pattern } = step;
            const recurrence = pattern?.kind === "fortnightly" ? "2 week" : null;
            const set = pairs({ accountName, amount, currency, date, days: daysOf(pattern), merchant, recurrence });
            return { ...base, kind: "payday", set };
        }
        default: {
            const { accountName, amount, currency, date, matching } = step;
            return {
                ...base,
                kind: "payment",
                set: pairs({ accountName, amount, currency, date, merchant: matching }),
            };
        }
    }
}
