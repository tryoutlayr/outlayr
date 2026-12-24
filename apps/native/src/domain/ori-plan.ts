import { roundMoney } from "@outlayr/money/round";
import type { PartsByEntry } from "@outlayr/money/split";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import type { Language } from "@/i18n/languages";
import type { EntryChange, EntryFind, PlanStep } from "@/lib/cloud-ai";

import type { CategoryMeta, InsightsCalendar } from "./insights";
import { minorUnitsFor } from "./money";
import { categoryScope, foldOriText, matchesText, named, namedCategories, resolveOriWindow } from "./ori-answer";
import type { OriMeasureSubject } from "./ori-answer";
import {
    foldName,
    resolveVoiceDraft,
    savableEntry,
    savableTransfer,
    spokenDateToLocal,
    uniqueMatch,
} from "./voice-entry";
import type { AccountCandidate, CategoryCandidate, ResolvedVoiceDraft } from "./voice-entry";

/** An expense or income already in the ledger. */
export interface SavedOriEntry {
    accountId: string | null;
    amount: number;
    categoryId: string | null;
    currency: string;
    date: Date;
    details: string | null;
    id: string;
    income: boolean;
    kind: "entry";
    note: string;
    /** Shared with people or paid in installments, so its amount is written in more than one place. */
    owed: boolean;
}

export interface SavedOriTransfer {
    amount: number;
    currency: string;
    date: Date;
    fromAccountId: string;
    id: string;
    kind: "transfer";
    note: string;
    /** One amount that left and arrived whole. Any other has numbers a sentence cannot set. */
    plain: boolean;
    toAccountId: string;
}

export type SavedOriItem = SavedOriEntry | SavedOriTransfer;

/** Only what changes. */
export interface OriPatch {
    accountId?: string;
    amount?: number;
    categoryId?: string;
    currency?: string;
    date?: Date;
    details?: string;
    merchant?: string;
}

export type PlanWrite =
    | { do: "add"; draft: ResolvedVoiceDraft }
    | { do: "delete"; item: SavedOriItem }
    | { do: "edit"; item: SavedOriItem; patch: OriPatch };

export type PlanProblem =
    | { kind: "byHand" | "incomplete" | "notFound" | "same" | "tooMany" }
    | { kind: "unknownAccount" | "unknownCategory"; name: string };

export type PlanRow = {
    /** Rows that share it all fit one thing that was said, so at most one of them is meant. */
    choice: string | null;
    key: string;
    name: string;
} & ({ problem: null; write: PlanWrite } | { problem: PlanProblem; write: null });

export interface OriPlanLedger {
    /** Archived ones too: what was paid from them can still be corrected. */
    accounts: readonly { archivedAt: Date | null; currency: string; id: string; name: string }[];
    categoriesById: ReadonlyMap<string, CategoryMeta>;
    /** Newest first. */
    items: readonly SavedOriItem[];
    parts: PartsByEntry;
}

export interface OriPlanInput {
    calendar: InsightsCalendar;
    /** What the server was told, which the new transactions are resolved against. */
    context: {
        accounts: readonly AccountCandidate[];
        accountsOmitted?: boolean;
        categories: readonly CategoryCandidate[];
        categoriesOmitted?: boolean;
        currency: string;
    };
    language: Language;
    ledger: OriPlanLedger;
    now: Date;
    plan: readonly PlanStep[];
}

/** Enough to recognize the right one; past it, the person can say more. */
const MAX_CHOICES = 10;
/** Every row is read before it is written, and nobody reads more than this. */
const MAX_FOUND = 100;

const SUBJECT_OF = {
    entry: "net",
    expense: "spent",
    income: "income",
    transfer: "net",
} as const satisfies Record<EntryFind["kind"], OriMeasureSubject>;

const isProblem = <T>(result: PlanProblem | readonly T[]): result is PlanProblem => !Array.isArray(result);

function nameOf(item: SavedOriItem, { accounts, categoriesById }: OriPlanLedger): string {
    if (item.kind === "entry") {
        const category = item.categoryId === null ? null : (categoriesById.get(item.categoryId)?.name ?? null);
        return item.note.trim() || (category ?? "");
    }
    const account = (id: string) => accounts.find((candidate) => candidate.id === id)?.name ?? "";
    return `${account(item.fromAccountId)} → ${account(item.toAccountId)}`;
}

const accountsOf = (item: SavedOriItem) =>
    item.kind === "entry" ? [item.accountId] : [item.fromAccountId, item.toAccountId];

function itemsFor(find: EntryFind, { calendar, language, ledger, now }: OriPlanInput) {
    const { accountName, amount, categoryName, kind, period } = find;
    const { accounts, categoriesById, items, parts } = ledger;
    const held = accountName === null ? null : new Set(named(accountName, accounts).map(({ id }) => id));
    if (held?.size === 0) {
        return { kind: "unknownAccount", name: accountName ?? "" } as const;
    }
    const filed =
        categoryName === null
            ? null
            : categoryScope(namedCategories(categoryName, categoriesById, SUBJECT_OF[kind]), categoriesById);
    if (filed?.size === 0) {
        return { kind: "unknownCategory", name: categoryName ?? "" } as const;
    }
    const window = period === null ? null : resolveOriWindow(period, now, calendar, language);
    const matching = find.matching === null ? null : foldOriText(find.matching);

    const ofKind = (item: SavedOriItem) => {
        if (kind === "entry") {
            return true;
        }
        return item.kind === "transfer" ? kind === "transfer" : kind === (item.income ? "income" : "expense");
    };
    const inCategory = (item: SavedOriItem) =>
        filed === null ||
        (item.kind === "entry" &&
            [item.categoryId, ...(parts.get(item.id) ?? []).map((part) => part.categoryId)].some(
                (id) => id !== null && filed.has(id)
            ));
    const sameAmount = (item: SavedOriItem) => {
        const decimals = minorUnitsFor(item.currency);
        return amount === null || roundMoney(item.amount, decimals) === roundMoney(amount, decimals);
    };
    const texts = (item: SavedOriItem) => [
        item.note,
        item.kind === "entry" ? item.details : null,
        nameOf(item, ledger),
    ];
    return items.filter(
        (item) =>
            ofKind(item) &&
            inCategory(item) &&
            sameAmount(item) &&
            (held === null || accountsOf(item).some((id) => id !== null && held.has(id))) &&
            (window === null || (item.date >= window.start && item.date < window.end)) &&
            (matching === null || matchesText(texts(item), matching))
    );
}

type Found = { items: readonly SavedOriItem[]; unsure: boolean } | PlanProblem;

function found(find: EntryFind, input: OriPlanInput): Found {
    const items = itemsFor(find, input);
    if (isProblem(items)) {
        return items;
    }
    if (items.length === 0) {
        return { kind: "notFound" };
    }
    if (find.pick === "all") {
        return items.length > MAX_FOUND ? { kind: "tooMany" } : { items, unsure: false };
    }
    const unsure = find.pick === "one" && items.length > 1;
    return { items: items.slice(0, unsure ? MAX_CHOICES : 1), unsure };
}

const dayKey = (date: Date, { calendar }: OriPlanInput) =>
    zonedCalendar(calendar.zone ?? DEVICE_ZONE)
        .startOfDay(date)
        .getTime();

/** Leaves out what already is as asked, so "same" can be told from a change. */
function withoutSame(patch: OriPatch, item: SavedOriItem): OriPatch {
    const now: OriPatch = {
        amount: item.amount,
        currency: item.currency,
        details: item.kind === "entry" ? (item.details ?? "") : item.note,
        ...(item.kind === "entry" && {
            accountId: item.accountId ?? undefined,
            categoryId: item.categoryId ?? undefined,
            merchant: item.note,
        }),
    };
    // SAFETY: every key comes from `patch` itself; `entries` widens them to string.
    const changed = (Object.entries(patch) as [keyof OriPatch, OriPatch[keyof OriPatch]][]).filter(
        ([key, value]) => value !== undefined && now[key] !== value
    );
    return Object.fromEntries(changed);
}

function patchFor(set: EntryChange, item: SavedOriItem, input: OriPlanInput): OriPatch | PlanProblem {
    const { calendar, ledger, now } = input;
    const movesMoney = set.amount !== null || set.currency !== null;
    if (item.kind === "transfer") {
        const setsOther = [set.accountName, set.categoryName, set.currency, set.merchant].some(
            (value) => value !== null
        );
        if (setsOther || !item.plain) {
            return { kind: "byHand" };
        }
    } else if (
        (movesMoney && (item.owed || ledger.parts.has(item.id))) ||
        (set.categoryName !== null && ledger.parts.has(item.id))
    ) {
        return { kind: "byHand" };
    }
    const open = ledger.accounts.filter(({ archivedAt }) => archivedAt === null);
    const account = uniqueMatch(open, set.accountName, ({ name }) => name, { loose: true });
    if (set.accountName !== null && account === null) {
        return { kind: "unknownAccount", name: set.accountName };
    }
    const sameSide = [...ledger.categoriesById.values()].filter(
        ({ income }) => item.kind === "entry" && income === item.income
    );
    const category = uniqueMatch(sameSide, set.categoryName, ({ name }) => name, { loose: true });
    if (set.categoryName !== null && category === null) {
        return { kind: "unknownCategory", name: set.categoryName };
    }
    const currency = set.currency ?? item.currency;
    const date = set.date === null ? null : spokenDateToLocal(set.date, now, calendar.zone);
    const patch = withoutSame(
        {
            accountId: account?.id,
            amount: set.amount === null ? undefined : roundMoney(set.amount, minorUnitsFor(currency)),
            categoryId: category?.id,
            currency: set.currency ?? undefined,
            // The same day keeps its own hour.
            date: date === null || dayKey(date, input) === dayKey(item.date, input) ? undefined : date,
            details: set.details ?? undefined,
            merchant: set.merchant ?? undefined,
        },
        item
    );
    return Object.keys(patch).length === 0 ? { kind: "same" } : patch;
}

const saidOf = ({ accountName, categoryName, matching }: EntryFind) => matching ?? categoryName ?? accountName ?? "";

const addedName = (draft: ResolvedVoiceDraft, spoken: readonly (string | null)[]) =>
    draft.kind === "entry" ? draft.merchant.trim() : spoken.filter((name) => name !== null).join(" → ");

function addedRow(draft: ResolvedVoiceDraft, spoken: readonly (string | null)[], nth: number): PlanRow {
    const name = addedName(draft, spoken);
    // By name, so a row left out stays out when the next sentence takes another one away.
    const base = { choice: null, key: `add:${foldName(name)}:${nth}`, name };
    const problem = (kind: PlanProblem): PlanRow => ({ ...base, problem: kind, write: null });
    if (draft.kind === "entry") {
        if (draft.accountId === null && draft.spokenAccount !== null) {
            return problem({ kind: "unknownAccount", name: draft.spokenAccount });
        }
        if (savableEntry(draft) === null) {
            return problem({ kind: "incomplete" });
        }
    } else if (savableTransfer(draft) === null) {
        const missing = [draft.fromAccount, draft.toAccount].indexOf(null);
        const unheard = spoken[missing] ?? null;
        if (unheard !== null) {
            return problem({ kind: "unknownAccount", name: unheard });
        }
        return problem({ kind: missing === -1 ? "byHand" : "incomplete" });
    }
    return { ...base, problem: null, write: { do: "add", draft } };
}

function changedRows(step: Exclude<PlanStep, { do: "add" }>, index: number, input: OriPlanInput): PlanRow[] {
    const { ledger } = input;
    const result = found(step.find, input);
    if (!("items" in result)) {
        return [{ choice: null, key: `${step.do}:${index}`, name: saidOf(step.find), problem: result, write: null }];
    }
    const choice = result.unsure ? `${step.do}:${index}` : null;
    const rows = result.items.map((item): PlanRow => {
        const base = { choice, key: `${step.do}:${item.id}`, name: nameOf(item, ledger) };
        if (step.do === "delete") {
            return { ...base, problem: null, write: { do: "delete", item } };
        }
        const patch = patchFor(step.set, item, input);
        return "kind" in patch
            ? { ...base, problem: patch, write: null }
            : { ...base, problem: null, write: { do: "edit", item, patch } };
    });
    // Among several, the ones already as asked are not worth reading.
    return rows.some(({ write }) => write !== null) ? rows.filter(({ problem }) => problem?.kind !== "same") : rows;
}

/** One row per entry: what is deleted is not edited too, and two edits to the same entry are one. */
function merged(rows: readonly PlanRow[]): PlanRow[] {
    const deleted = new Set(
        rows.flatMap((row) => (row.write?.do === "delete" && row.choice === null ? [row.write.item.id] : []))
    );
    const byKey = new Map<string, PlanRow>();
    for (const row of rows) {
        const seen = byKey.get(row.key);
        if (row.write?.do === "edit" && deleted.has(row.write.item.id)) {
            continue;
        }
        if (seen?.write?.do === "edit" && row.write?.do === "edit") {
            const patch = { ...seen.write.patch, ...row.write.patch };
            byKey.set(row.key, { ...row, problem: null, write: { ...row.write, patch } });
        } else if (seen?.write == null) {
            byKey.set(row.key, row);
        }
    }
    return [...byKey.values()];
}

/** Turns what was asked into rows to check. Nothing here is a guess: what does not fit exactly is a problem to read. */
export function resolveOriPlan(input: OriPlanInput): PlanRow[] {
    const { calendar, context, now, plan } = input;
    const sameName = new Map<string, number>();
    return merged(
        plan.flatMap((step, index) => {
            if (step.do !== "add") {
                return changedRows(step, index, input);
            }
            const { draft } = step;
            const spoken = draft.kind === "transfer" ? [draft.fromAccountName, draft.toAccountName] : [];
            const resolved = resolveVoiceDraft({ ...context, draft, now, zone: calendar.zone });
            const name = foldName(addedName(resolved, spoken));
            const nth = sameName.get(name) ?? 0;
            sameName.set(name, nth + 1);
            return [addedRow(resolved, spoken, nth)];
        })
    );
}

/** The person's own taps, over what each row starts as. */
export type PlanChoices = ReadonlyMap<string, boolean>;

export interface ReadPlan {
    choices: PlanChoices;
    rows: readonly PlanRow[];
}

export const isChosen = (row: PlanRow, choices: PlanChoices) =>
    row.write !== null && (choices.get(row.key) ?? row.choice === null);

export function toggled(rows: readonly PlanRow[], choices: PlanChoices, key: string): PlanChoices {
    const row = rows.find((candidate) => candidate.key === key);
    if (row === undefined || row.write === null) {
        return choices;
    }
    const next = new Map(choices);
    const chosen = !isChosen(row, choices);
    if (chosen && row.choice !== null) {
        for (const other of rows) {
            if (other.write !== null && other.choice === row.choice) {
                next.set(other.key, false);
            }
        }
    }
    return next.set(key, chosen);
}

export const chosenWrites = ({ choices, rows }: ReadPlan): PlanWrite[] =>
    rows.flatMap((row) => (row.write !== null && isChosen(row, choices) ? [row.write] : []));
