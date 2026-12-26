import { isPerson, toAccountKind } from "@outlayr/money/account-kind";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import type { BudgetStep, DebtStep, GoalStep, MoneyStep, PaydayStep, PaymentStep } from "@/lib/cloud-ai";

import type { DebtVerb } from "./debts";
import type { CategoryMeta, InsightsCalendar } from "./insights";
import { minorUnitsFor } from "./money";
import { foldOriText, matchesText, named } from "./ori-answer";
import type { SetupWrite } from "./ori-setup";
import { payDates, twiceOn } from "./payday";
import type { PayPattern } from "./payday";
import { blocksSavedCurrency, fillsFullCap, FREE_BUDGETS, fullAccountCaps } from "./pro-limits";
import { foldName, RECURRING_TYPE_OF, spokenDateToLocal, uniqueMatch } from "./voice-entry";

export interface SavedOriBudget {
    amount: number;
    /** Null is the limit on all spending. */
    categoryId: string | null;
    currency: string;
    id: string;
    type: number;
}

export interface SavedOriGoal {
    accountId: string;
    amount: number;
    currency: string;
    date: Date;
    id: string;
    name: string;
}

/** A loan, or a purchase paid in installments, with something still to pay. */
export interface OriOwed {
    accountId: string;
    count: number;
    currency: string;
    due: Date;
    /** False when a missing rate leaves what is owed uncertain. */
    exact: boolean;
    /** The account a loan is usually paid from. */
    fromAccountId: string | null;
    id: string;
    kind: "loan" | "order";
    /** The interest due, which a payment has to go past. */
    least: number;
    left: number;
    name: string;
    next: number;
    nth: number;
}

export interface OriAccount {
    archivedAt: Date | null;
    currency: string;
    id: string;
    kind: string;
    name: string;
    /** What a person owes, below zero when it is owed to them. Null when a missing rate hides it, or for a bank. */
    owes: number | null;
}

/** What a write was decided on, as it stood: any of it changed since, and the write may mean something else. */
type Read = readonly (CategoryMeta | OriAccount)[];

export interface OriMoneyLedger {
    /** Archived ones too: they still count toward what a free plan holds. */
    accounts: readonly OriAccount[];
    budgets: readonly SavedOriBudget[];
    categoriesById: ReadonlyMap<string, CategoryMeta>;
    currency: string;
    goals: readonly SavedOriGoal[];
    /** The one due first comes first. */
    owed: readonly OriOwed[];
}

/** Only what changes. */
export interface GoalPatch {
    amount?: number;
    date?: Date;
    name?: string;
}

export type MoneyWrite =
    | {
          amount: number;
          categoryId: string | null;
          currency: string;
          do: "budget";
          read: Read;
          type: number;
          was: SavedOriBudget | null;
      }
    | { do: "removeBudget"; read: Read; was: SavedOriBudget }
    | { accountId: string; amount: number; currency: string; date: Date; do: "goal"; name: string; read: Read }
    | { do: "editGoal"; goal: SavedOriGoal; patch: GoalPatch; read: Read }
    | { do: "removeGoal"; goal: SavedOriGoal; read: Read }
    | {
          accountId: string | null;
          amount: number;
          /** Bought or sold on credit: an entry of its own, and no money moved yet. */
          categoryId: string | null;
          currency: string;
          date: Date;
          details: string | null;
          do: "debt";
          /** Null is someone the ledger does not have yet. */
          personId: string | null;
          personName: string;
          read: Read;
          verb: DebtVerb;
      }
    | { accountId: string; amount: number; date: Date; do: "pay"; owed: OriOwed; read: Read }
    | {
          accountId: string;
          amount: number;
          currency: string;
          do: "payday";
          name: string | null;
          next: Date;
          pattern: PayPattern;
          read: Read;
      };

export type MoneyProblem =
    | {
          kind:
              | "byHand"
              | "incomplete"
              | "nameTaken"
              | "notHere"
              | "needsAccount"
              | "needsDate"
              | "needsPro"
              | "notFound"
              | "otherCurrency"
              | "same"
              | "tooMuch";
      }
    | { kind: "unknownAccount" | "unknownCategory" | "unknownPerson"; name: string };

export type MoneyRow = { choice: string | null; key: string; name: string; payday?: true } & (
    | { problem: MoneyProblem; write: null }
    | { problem: null; write: MoneyWrite }
);

export interface MoneyInput {
    calendar: InsightsCalendar;
    ledger: OriMoneyLedger;
    now: Date;
    /** Tells apart two rows that say the same, by what they say. */
    nthKey: (key: string) => string;
}

/** Enough to recognize the right one; past it, the person can say more. */
export const MAX_CHOICES = 10;

const zoneOf = ({ calendar }: MoneyInput) => calendar.zone ?? DEVICE_ZONE;

const rounded = (amount: number, currency: string) => roundMoney(amount, minorUnitsFor(currency));

const problemRow = (key: string, name: string, problem: MoneyProblem): MoneyRow => ({
    choice: null,
    key,
    name,
    problem,
    write: null,
});

function isProblem(value: MoneyProblem | OriAccount): value is MoneyProblem {
    return !("id" in value);
}

const openBanks = ({ accounts }: OriMoneyLedger) =>
    accounts.filter((account) => account.archivedAt === null && !isPerson(account));

/** The account that was named, or the only one there is. With several and none named, the person has to say it. */
function accountFor(name: string | null, ledger: OriMoneyLedger): MoneyProblem | OriAccount {
    const banks = openBanks(ledger);
    if (name !== null) {
        return uniqueMatch(banks, name, (account) => account.name, { loose: true }) ?? { kind: "unknownAccount", name };
    }
    const own = banks.filter(({ kind }) => toAccountKind(kind) === "asset");
    return own.length === 1 && own[0] !== undefined ? own[0] : { kind: "needsAccount" };
}

const categoryFor = (name: string | null, income: boolean, { categoriesById }: OriMoneyLedger) =>
    uniqueMatch(
        [...categoriesById.values()].filter((category) => category.income === income),
        name,
        (category) => category.name,
        { loose: true }
    );

function budgetRow(step: BudgetStep, { ledger }: MoneyInput): MoneyRow {
    const category = categoryFor(step.categoryName, false, ledger);
    const name = category?.name ?? step.categoryName ?? "";
    const key = `budget:${category?.id ?? foldName(name)}`;
    if (step.categoryName !== null && category === null) {
        return problemRow(key, name, { kind: "unknownCategory", name });
    }
    const categoryId = category?.id ?? null;
    const read = category === null ? [] : [category];
    const was = ledger.budgets.find((budget) => budget.categoryId === categoryId) ?? null;
    if (step.amount === null) {
        return was === null
            ? problemRow(key, name, { kind: "notFound" })
            : { choice: null, key, name, problem: null, write: { do: "removeBudget", read, was } };
    }
    const { currency } = ledger;
    if (step.currency !== null && step.currency !== currency) {
        return problemRow(key, name, { kind: "otherCurrency" });
    }
    const amount = rounded(step.amount, currency);
    const type = step.unit === null ? (was?.type ?? RECURRING_TYPE.monthly) : RECURRING_TYPE_OF[step.unit];
    if (amount <= 0) {
        return problemRow(key, name, { kind: "incomplete" });
    }
    if (was !== null && was.amount === amount && was.currency === currency && was.type === type) {
        return problemRow(key, name, { kind: "same" });
    }
    const write = { amount, categoryId, currency, do: "budget", read, type, was } as const;
    return { choice: null, key, name, problem: null, write };
}

/** A deadline that has already come would leave no days to save in. */
function deadline(date: string, input: MoneyInput): Date | null {
    const calendar = zonedCalendar(zoneOf(input));
    const said = spokenDateToLocal(date, input.now, zoneOf(input));
    return said >= calendar.nextDayStart(input.now.getTime()) ? said : null;
}

function newGoalRow(step: GoalStep, input: MoneyInput): MoneyRow {
    const { ledger } = input;
    const { currency } = ledger;
    const account = accountFor(step.accountName, ledger);
    const name = step.name ?? (isProblem(account) ? "" : account.name);
    const key = `goal:add:${foldName(name)}`;
    if (step.currency !== null && step.currency !== currency) {
        return problemRow(key, name, { kind: "otherCurrency" });
    }
    const amount = rounded(step.amount ?? 0, currency);
    if (amount <= 0) {
        return problemRow(key, name, { kind: "incomplete" });
    }
    if (isProblem(account)) {
        return problemRow(key, name, account);
    }
    const date = step.date === null ? null : deadline(step.date, input);
    return date === null
        ? problemRow(key, name, { kind: "needsDate" })
        : {
              choice: null,
              key,
              name,
              problem: null,
              write: { accountId: account.id, amount, currency, date, do: "goal", name, read: [account] },
          };
}

function goalPatch(step: GoalStep, goal: SavedOriGoal, input: MoneyInput): GoalPatch | MoneyProblem {
    // Its account is where its progress is counted from, so another one is another goal.
    if (step.accountName !== null) {
        return { kind: "byHand" };
    }
    if (step.currency !== null && step.currency !== goal.currency) {
        return { kind: "otherCurrency" };
    }
    const amount = step.amount === null ? null : rounded(step.amount, goal.currency);
    if (amount !== null && amount <= 0) {
        return { kind: "incomplete" };
    }
    const date = step.date === null ? null : deadline(step.date, input);
    if (step.date !== null && date === null) {
        return { kind: "needsDate" };
    }
    const { dayKey } = zonedCalendar(zoneOf(input));
    const patch: GoalPatch = {
        ...(amount !== null && amount !== goal.amount && { amount }),
        ...(date !== null && dayKey(date.getTime()) !== dayKey(goal.date.getTime()) && { date }),
        ...(step.name !== null && step.name !== goal.name && { name: step.name }),
    };
    return Object.keys(patch).length === 0 ? { kind: "same" } : patch;
}

function goalRows(step: GoalStep, index: number, input: MoneyInput): MoneyRow[] {
    if (step.how === "add") {
        return [newGoalRow(step, input)];
    }
    const { accounts, goals } = input.ledger;
    const wanted = step.matching === null ? null : foldOriText(step.matching);
    // By the whole name: "Cash" is not "Cashback", and only the goal shows on the row.
    const idsOf = (name: string) => new Set(named(name, accounts).map(({ id }) => id));
    const called = idsOf(step.matching ?? "");
    const heldIn = step.how === "delete" && step.accountName !== null ? idsOf(step.accountName) : null;
    const meant = goals.filter(
        (goal) =>
            (wanted === null || matchesText([goal.name], wanted) || called.has(goal.accountId)) &&
            (heldIn === null || heldIn.has(goal.accountId))
    );
    if (meant.length === 0) {
        return [problemRow(`goal:${index}`, step.matching ?? step.accountName ?? "", { kind: "notFound" })];
    }
    // Two accounts can share the name said, and only one of them hold a goal: not a reason to pick it for them.
    const choice = meant.length > 1 || (heldIn !== null && heldIn.size > 1) ? `goal:${index}` : null;
    return meant.slice(0, MAX_CHOICES).map((goal): MoneyRow => {
        const base = { choice, key: `${choice ?? "goal"}:${goal.id}`, name: goal.name };
        const read = accounts.filter(({ id }) => id === goal.accountId);
        if (step.how === "delete") {
            return { ...base, problem: null, write: { do: "removeGoal", goal, read } };
        }
        const patch = goalPatch(step, goal, input);
        return "kind" in patch
            ? { ...base, problem: patch, write: null }
            : { ...base, problem: null, write: { do: "editGoal", goal, patch, read } };
    });
}

/** Whether paying it back leaves nobody owing the other way. */
function settles({ owes }: OriAccount, verb: DebtVerb, amount: number): MoneyProblem | null {
    if (owes === null) {
        return { kind: "byHand" };
    }
    return amount > (verb === "gotPaidBack" ? owes : -owes) ? { kind: "tooMuch" } : null;
}

function debtRow(step: DebtStep, person: OriAccount | null, input: MoneyInput): MoneyProblem | MoneyWrite {
    const { ledger, now } = input;
    const { amount: said, details, verb } = step;
    const account = uniqueMatch(openBanks(ledger), step.accountName, ({ name }) => name, { loose: true });
    if (step.accountName !== null && account === null) {
        return { kind: "unknownAccount", name: step.accountName };
    }
    const opens = verb === "borrowed" || verb === "lent";
    if (person === null && !opens) {
        return { kind: "unknownPerson", name: step.person };
    }
    // With an account, the money moved, and what it was for is only a detail.
    const onCredit = opens && account === null ? step.categoryName : null;
    const category = categoryFor(onCredit, verb === "lent", ledger);
    // "I lent Ana 50 for food" sold nothing, so a category for spending leaves a plain loan.
    const isSpending = verb === "lent" && categoryFor(onCredit, false, ledger) !== null;
    if (onCredit !== null && category === null && !isSpending) {
        return { kind: "unknownCategory", name: onCredit };
    }
    const currency = account?.currency ?? step.currency ?? person?.currency ?? ledger.currency;
    if ((step.currency ?? currency) !== currency || (person?.currency ?? currency) !== currency) {
        return { kind: "otherCurrency" };
    }
    const amount = rounded(said, currency);
    if (amount <= 0) {
        return { kind: "incomplete" };
    }
    return (
        (person === null || opens ? null : settles(person, verb, amount)) ?? {
            accountId: account?.id ?? null,
            amount,
            categoryId: category?.id ?? null,
            currency,
            date: spokenDateToLocal(step.date, now, zoneOf(input)),
            details,
            do: "debt",
            personId: person?.id ?? null,
            personName: person?.name ?? step.person.trim(),
            read: [account, person, category].filter((row) => row !== null),
            verb,
        }
    );
}

function debtRows(step: DebtStep, index: number, input: MoneyInput): MoneyRow[] {
    const people = named(
        step.person,
        input.ledger.accounts.filter((account) => isPerson(account))
    );
    const open = people.filter(({ archivedAt }) => archivedAt === null);
    const key = input.nthKey(`debt:${step.verb}:${foldName(step.person)}:${step.amount}`);
    // Another one by the same name would split what they owe in two.
    if (open.length === 0 && people.length > 0) {
        return [problemRow(key, step.person, { kind: "byHand" })];
    }
    const choice = open.length > 1 ? `debt:${index}` : null;
    return (open.length === 0 ? [null] : open.slice(0, MAX_CHOICES)).map((person): MoneyRow => {
        const result = debtRow(step, person, input);
        const base = {
            choice,
            key: choice === null ? key : `${choice}:${person?.id ?? ""}`,
            name: person?.name ?? step.person.trim(),
        };
        return "do" in result ? { ...base, problem: null, write: result } : { ...base, problem: result, write: null };
    });
}

function payment(step: PaymentStep, owed: OriOwed, input: MoneyInput): MoneyProblem | MoneyWrite {
    const { ledger, now } = input;
    const usual = step.accountName === null ? openBanks(ledger).find(({ id }) => id === owed.fromAccountId) : undefined;
    const account = usual ?? accountFor(step.accountName, ledger);
    if (isProblem(account)) {
        return account;
    }
    if (!owed.exact || account.id === owed.accountId) {
        return { kind: "byHand" };
    }
    if (account.currency !== owed.currency || (step.currency !== null && step.currency !== owed.currency)) {
        return { kind: "otherCurrency" };
    }
    const amount = rounded(step.amount ?? owed.next, owed.currency);
    if (amount <= 0) {
        return { kind: "incomplete" };
    }
    if (amount > owed.left) {
        return { kind: "tooMuch" };
    }
    return owed.kind === "loan" && amount <= owed.least
        ? { kind: "byHand" }
        : {
              accountId: account.id,
              amount,
              date: spokenDateToLocal(step.date, now, zoneOf(input)),
              do: "pay",
              owed,
              read: [account],
          };
}

function paymentRows(step: PaymentStep, index: number, input: MoneyInput): MoneyRow[] {
    const { accounts, owed } = input.ledger;
    const wanted = step.matching === null ? null : foldOriText(step.matching);
    const lender = (id: string) => accounts.find((account) => account.id === id)?.name ?? null;
    const meant = owed.filter((due) => wanted === null || matchesText([due.name, lender(due.accountId)], wanted));
    if (meant.length === 0) {
        return [problemRow(`pay:${index}`, step.matching ?? "", { kind: "notFound" })];
    }
    const choice = meant.length > 1 ? `pay:${index}` : null;
    return meant.slice(0, MAX_CHOICES).map((due): MoneyRow => {
        const result = payment(step, due, input);
        const base = {
            choice,
            key: choice === null ? input.nthKey(`pay:${due.id}:${step.amount ?? ""}`) : `${choice}:${due.id}`,
            name: due.name,
        };
        return "do" in result ? { ...base, problem: null, write: result } : { ...base, problem: result, write: null };
    });
}

const patternOf = (pattern: NonNullable<PaydayStep["pattern"]>): PayPattern =>
    pattern.kind === "twice" ? twiceOn(pattern.first, pattern.second) : pattern;

function paydayRow(step: PaydayStep, input: MoneyInput): MoneyRow {
    const { ledger, now } = input;
    const name = step.name ?? "";
    const key = input.nthKey(`payday:${foldName(name)}:${step.amount}`);
    const account = accountFor(step.accountName, ledger);
    if (isProblem(account)) {
        return problemRow(key, name, account);
    }
    // Every other Friday is one of two, and only a day tells which.
    if (step.pattern === null || (step.pattern.kind === "fortnightly" && step.date === null)) {
        return problemRow(key, name, { kind: "needsDate" });
    }
    const currency = step.currency ?? account.currency;
    const amount = rounded(step.amount, currency);
    const pattern = patternOf(step.pattern);
    const calendar = zonedCalendar(zoneOf(input));
    const said = step.date === null ? null : spokenDateToLocal(step.date, now, zoneOf(input));
    // Today's pay may already be in the ledger, so without a date said it starts from the one after.
    const from = said !== null && said >= calendar.startOfDay(now) ? said : calendar.nextDayStart(now.getTime());
    const [next] = payDates(pattern, from, 1, zoneOf(input));
    // "The next one is Thursday" and "every Friday" cannot both be right.
    if (said !== null && next !== undefined && calendar.dayKey(next.getTime()) !== calendar.dayKey(said.getTime())) {
        return problemRow(key, name, { kind: "needsDate" });
    }
    return amount <= 0 || next === undefined
        ? problemRow(key, name, { kind: "incomplete" })
        : {
              choice: null,
              key,
              name,
              problem: null,
              write: {
                  accountId: account.id,
                  amount,
                  currency,
                  do: "payday",
                  name: step.name,
                  next,
                  pattern,
                  read: [account],
              },
          };
}

export function moneyRows(step: MoneyStep, index: number, input: MoneyInput): MoneyRow[] {
    switch (step.do) {
        case "budget": {
            return [budgetRow(step, input)];
        }
        case "goal": {
            return goalRows(step, index, input);
        }
        case "debt": {
            return debtRows(step, index, input);
        }
        case "payment": {
            return paymentRows(step, index, input);
        }
        default: {
            return [{ ...paydayRow(step, input), payday: true }];
        }
    }
}

/** What a payment brings down. Two in one plan would each be checked against all of it. */
export function broughtDown(write: MoneyWrite | null): string | null {
    if (write?.do === "pay") {
        return write.owed.id;
    }
    return write?.do === "debt" && (write.verb === "gotPaidBack" || write.verb === "paidBack") ? write.personId : null;
}

type KeyedWrite = Pick<MoneyRow, "choice" | "key"> & { write: MoneyWrite | null };

/** The account whose debt the write brings down, checked against what it owes now. */
const settled = (write: MoneyWrite | null) => (write?.do === "pay" ? write.owed.accountId : broughtDown(write));

/** The rows that fit alone but not with another: one before them, or an entry that moves what is owed. */
export function clashes(rows: readonly KeyedWrite[], moved: ReadonlySet<string>): Map<string, MoneyProblem> {
    const problems = new Map<string, MoneyProblem>();
    const paid = new Set<string>();
    const added: { currency: string; name: string }[] = [];
    for (const { choice, key, write } of rows) {
        const target = choice === null ? broughtDown(write) : null;
        if (moved.has(settled(write) ?? "") || (target !== null && paid.has(target))) {
            problems.set(key, { kind: "byHand" });
        }
        if (target !== null) {
            paid.add(target);
        }
        if (write?.do === "debt" && write.personId === null) {
            const { currency, personName: name } = write;
            const [first] = named(name, added);
            if (first === undefined) {
                added.push({ currency, name });
            } else if (first.currency !== currency) {
                problems.set(key, { kind: "otherCurrency" });
            }
        }
    }
    return problems;
}

type Held = Pick<OriAccount, "currency" | "kind" | "name">;

/** The account a write leaves behind, over the one it changes. */
function accountAfter(write: MoneyWrite | SetupWrite | null): { before: OriAccount | null; now: Held } | null {
    if (write?.do === "addAccount") {
        return { before: null, now: write };
    }
    if (write?.do === "renameAccount") {
        return { before: write.account, now: { ...write.account, name: write.name } };
    }
    return write?.do === "debt" && write.personId === null
        ? { before: null, now: { currency: write.currency, kind: "person", name: write.personName } }
        : null;
}

/** The rows that would take a free plan past what it holds, counted together: each alone could still fit. */
export function pastFreePlan(
    rows: readonly { key: string; write: MoneyWrite | SetupWrite | null }[],
    { accounts, budgets }: OriMoneyLedger
): Set<string> {
    const past = new Set<string>();
    // As the rows before leave them: two renames can each fit alone.
    const held = new Map<string, Held>(accounts.map((account) => [account.id, account]));
    let limits = budgets.filter(({ categoryId }) => categoryId !== null).length;
    for (const { key, write } of rows) {
        if (write?.do === "budget" && write.was === null && write.categoryId !== null) {
            if (limits >= FREE_BUDGETS) {
                past.add(key);
            }
            limits += 1;
        }
        const after = accountAfter(write);
        if (after === null) {
            continue;
        }
        const { before, now } = after;
        // Two debts with someone new add them once.
        const added = [...held].flatMap(([id, row]) => (accounts.some((account) => account.id === id) ? [] : [row]));
        if (now.kind === "person" && named(now.name, added.filter(isPerson)).length > 0) {
            continue;
        }
        const others = [...held].flatMap(([id, row]) => (id === before?.id ? [] : [row]));
        const caps = fullAccountCaps([...held.values()], true);
        if (fillsFullCap(caps, now, before) || blocksSavedCurrency(now, before, others, true)) {
            past.add(key);
        } else {
            held.set(before?.id ?? key, now);
        }
    }
    return past;
}

const same = <Row extends OriOwed | SavedOriBudget | SavedOriGoal>(now: Row | undefined, was: Row | null) =>
    JSON.stringify(now ?? null) === JSON.stringify(was);

/** Whether everything the write was read from is still as it was. */
export function moneyStillReads(write: MoneyWrite, ledger: OriMoneyLedger): boolean {
    const asRead = (read: Read) =>
        read.every((was) => {
            const now = ledger.categoriesById.get(was.id) ?? ledger.accounts.find(({ id }) => id === was.id);
            return JSON.stringify(now) === JSON.stringify(was);
        });
    switch (write.do) {
        case "budget": {
            const now = ledger.budgets.find(({ categoryId }) => categoryId === write.categoryId);
            return ledger.currency === write.currency && asRead(write.read) && same(now, write.was);
        }
        case "removeBudget": {
            const now = ledger.budgets.find(({ id }) => id === write.was.id);
            return asRead(write.read) && same(now, write.was);
        }
        case "goal": {
            return ledger.currency === write.currency && asRead(write.read);
        }
        case "editGoal":
        case "removeGoal": {
            const now = ledger.goals.find(({ id }) => id === write.goal.id);
            return asRead(write.read) && same(now, write.goal);
        }
        case "debt": {
            const { personId, personName, read } = write;
            const stillNew =
                personId !== null ||
                named(
                    personName,
                    ledger.accounts.filter((row) => isPerson(row))
                ).length === 0;
            return stillNew && asRead(read);
        }
        case "pay": {
            const now = ledger.owed.find(({ id }) => id === write.owed.id);
            return asRead(write.read) && same(now, write.owed);
        }
        default: {
            return asRead(write.read);
        }
    }
}
