import { isPerson } from "@outlayr/money/account-kind";
import { roundMoney } from "@outlayr/money/round";
import type { PartsByEntry } from "@outlayr/money/split";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import type { Language } from "@/i18n/languages";
import type { EntryChange, EntryFind, MoneyStep, PlanStep, SetupStep } from "@/lib/cloud-ai";

import type { InsightsCalendar } from "./insights";
import { minorUnitsFor } from "./money";
import { categoryScope, foldOriText, matchesText, named, namedCategories, resolveOriWindow } from "./ori-answer";
import type { OriMeasureSubject } from "./ori-answer";
import type { Brand } from "./ori-brand";
import { broughtDown, clashes, MAX_CHOICES, moneyRows, moneyStillReads, pastFreePlan } from "./ori-money";
import type { MoneyProblem, MoneyWrite, OriMoneyLedger } from "./ori-money";
import { accountsCalled, setupRows, setupStillReads } from "./ori-setup";
import type { OriSetting, OriSettings, SettingWrite, SetupWrite } from "./ori-setup";
import {
    foldName,
    resolveVoiceDraft,
    savableEntry,
    savableTransfer,
    spokenDateToLocal,
    uniqueMatch,
} from "./voice-entry";
import type { AccountCandidate, CategoryCandidate, ResolvedVoiceDraft, ResolvedVoiceEntry } from "./voice-entry";
import type { VoiceEntryCorrections } from "./voice-review";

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

/** The photo an entry was read from: the file already on disk, and what the receipt lists. */
export interface KeptPhoto {
    /** Null when the file could not be written. */
    imageUri: string | null;
    receipt: string | null;
}

export type EntryWrite =
    | { do: "add"; draft: ResolvedVoiceDraft; kept?: KeptPhoto }
    | { do: "delete"; item: SavedOriItem }
    | { do: "edit"; item: SavedOriItem; patch: OriPatch };

export type PlanWrite = EntryWrite | MoneyWrite | SetupWrite;

export type PlanProblem =
    | MoneyProblem
    | { kind: "tooMany" }
    /** The one a tap can settle, so it keeps what it would add. */
    | { draft: ResolvedVoiceEntry; kind: "needsCategory" };

/** What one step comes to. */
export type StepRow = {
    /** Rows that share it all fit one thing that was said, so at most one of them is meant. */
    choice: string | null;
    key: string;
    name: string;
    /** Pay that has no name is still told apart from an entry when it cannot be saved. */
    payday?: true;
    /** A setting is named by the screen, in the words the settings use. */
    setting?: OriSetting;
} & ({ problem: null; write: PlanWrite } | { problem: PlanProblem; write: null });

export type PlanRow = StepRow & {
    /** Where in the plan the steps are that it carries out. The last one made it; the ones before went into it. */
    steps: readonly number[];
};

export interface OriPlanLedger extends OriMoneyLedger {
    /** Newest first. */
    items: readonly SavedOriItem[];
    parts: PartsByEntry;
    presets: readonly { income: boolean; name: string }[];
    settings: OriSettings;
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
    /** On the free plan, which holds only so many budgets and people. */
    locked: boolean;
    now: Date;
    plan: readonly PlanStep[];
}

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
    // Every text contains an empty one.
    if (matching === "") {
        return [];
    }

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

/** Another day at the same hour, which nobody said anything about. */
function movedTo(day: string, was: Date, { calendar, now }: OriPlanInput): Date {
    const zoned = zonedCalendar(calendar.zone ?? DEVICE_ZONE);
    const said = spokenDateToLocal(day, now, calendar.zone);
    const { date, month, year } = zoned.parts(said.getTime());
    const { hours, minutes } = zoned.parts(was.getTime());
    const moved = zoned.at(year, month, date, hours, minutes);
    // Later today has not come yet, and the ledger would hold it as upcoming.
    return moved > now && said <= now ? now : moved;
}

/** The amount in the decimals of the currency it ends up in. Null when that leaves nothing of it. */
function roundedPatch(patch: OriPatch, item: SavedOriItem): OriPatch | null {
    if (patch.amount === undefined && patch.currency === undefined) {
        return patch;
    }
    const amount = roundMoney(patch.amount ?? item.amount, minorUnitsFor(patch.currency ?? item.currency));
    if (amount <= 0) {
        return null;
    }
    return patch.amount === undefined && amount === item.amount ? patch : { ...patch, amount };
}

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
    const { ledger } = input;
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
    const open = ledger.accounts.filter((row) => row.archivedAt === null && !isPerson(row));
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
    const date = set.date === null ? null : movedTo(set.date, item.date, input);
    const patch = withoutSame(
        {
            accountId: account?.id,
            amount: set.amount ?? undefined,
            categoryId: category?.id,
            currency: set.currency ?? undefined,
            // The same day keeps its own hour.
            date: date === null || dayKey(date, input) === dayKey(item.date, input) ? undefined : date,
            details: set.details ?? undefined,
            merchant: set.merchant ?? undefined,
        },
        item
    );
    const rounded = roundedPatch(patch, item);
    // As said: another sentence may still change the currency it is rounded in.
    return rounded !== null && Object.keys(withoutSame(rounded, item)).length === 0 ? { kind: "same" } : patch;
}

const saidOf = ({ accountName, categoryName, matching }: EntryFind) => matching ?? categoryName ?? accountName ?? "";

const addedName = (draft: ResolvedVoiceDraft, spoken: readonly (string | null)[]) =>
    draft.kind === "entry" ? draft.merchant.trim() : spoken.filter((name) => name !== null).join(" → ");

function addedRow(draft: ResolvedVoiceDraft, spoken: readonly (string | null)[], nth: number): StepRow {
    const name = addedName(draft, spoken);
    // By what it says, so a row left out stays out when the next sentence takes another one away.
    const base = { choice: null, key: `add:${foldName(name)}:${draft.amount}:${nth}`, name };
    const problem = (kind: PlanProblem): StepRow => ({ ...base, problem: kind, write: null });
    if (draft.kind === "entry") {
        if (draft.accountId === null && draft.spokenAccount !== null) {
            return problem({ kind: "unknownAccount", name: draft.spokenAccount });
        }
        if (savableEntry(draft) === null) {
            const onlyUnfiled = draft.amount > 0 && name !== "" && !draft.accountUnresolved;
            return problem(onlyUnfiled ? { draft, kind: "needsCategory" } : { kind: "incomplete" });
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

function changedRows(step: Extract<PlanStep, { find: EntryFind }>, index: number, input: OriPlanInput): StepRow[] {
    const { ledger } = input;
    const result = found(step.find, input);
    if (!("items" in result)) {
        return [{ choice: null, key: `${step.do}:${index}`, name: saidOf(step.find), problem: result, write: null }];
    }
    const choice = result.unsure ? `${step.do}:${index}` : null;
    const rows = result.items.map((item): StepRow => {
        // One of several that may be meant never merges with a change that is sure of its entry.
        const base = { choice, key: `${choice ?? step.do}:${item.id}`, name: nameOf(item, ledger) };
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

export const isEntryWrite = (write: PlanWrite): write is EntryWrite =>
    write.do === "add" || write.do === "delete" || write.do === "edit";

const SETUP: ReadonlySet<PlanWrite["do"]> = new Set([
    "addAccount",
    "addCategory",
    "archiveAccount",
    "renameAccount",
    "renameCategory",
    "setting",
] satisfies SetupWrite["do"][]);

export const isSetupWrite = (write: PlanWrite): write is SetupWrite => SETUP.has(write.do);

export const isSettingWrite = (write: PlanWrite): write is SettingWrite => write.do === "setting";

const beyondEntries = (write: PlanWrite | null) => (write === null || isEntryWrite(write) ? null : write);

const moneyIn = (write: PlanWrite | null) =>
    write === null || isEntryWrite(write) || isSetupWrite(write) ? null : write;

const isSetupStep = (step: PlanStep): step is SetupStep =>
    step.do === "account" || step.do === "category" || step.do === "setting";

const isMoneyStep = (step: PlanStep): step is MoneyStep => !("find" in step || "draft" in step || isSetupStep(step));

/** The accounts whose balance a change to a saved entry can move. */
function movedAccounts(writes: readonly (PlanWrite | null)[]): Set<string> {
    const ids = writes.flatMap((write) => {
        if (write?.do !== "delete" && write?.do !== "edit") {
            return [];
        }
        const { item } = write;
        return item.kind === "entry" ? [item.accountId] : [item.fromAccountId, item.toAccountId];
    });
    return new Set(ids.filter((id) => id !== null));
}

/** One row per entry: what is deleted is not edited too, and two edits to the same entry are one. */
function merged(rows: readonly PlanRow[]): PlanRow[] {
    const deleted = new Set(
        rows.flatMap((row) => (row.write?.do === "delete" && row.choice === null ? [row.write.item.id] : []))
    );
    const byKey = new Map<string, PlanRow>();
    /** The edits that went into deleting their entry. */
    const undone = new Map<string, number[]>();
    for (const read of rows) {
        const seen = byKey.get(read.key);
        if (read.write?.do === "edit" && deleted.has(read.write.item.id)) {
            if (read.choice === null) {
                const { id } = read.write.item;
                undone.set(id, [...(undone.get(id) ?? []), ...read.steps]);
            }
            continue;
        }
        const row = { ...read, steps: [...(seen?.steps ?? []), ...read.steps] };
        if (seen?.write?.do === "edit" && row.write?.do === "edit") {
            const patch = { ...seen.write.patch, ...row.write.patch };
            byKey.set(row.key, { ...row, problem: null, write: { ...row.write, patch } });
        } else if (seen?.write?.do === "editGoal" && row.write?.do === "editGoal") {
            const patch = { ...seen.write.patch, ...row.write.patch };
            byKey.set(row.key, { ...row, problem: null, write: { ...row.write, patch } });
        } else if (seen?.write == null || (row.write !== null && !isEntryWrite(row.write))) {
            // Two limits for the same category: the last one said is the one they want.
            byKey.set(row.key, row);
        } else {
            byKey.set(row.key, { ...seen, steps: [...read.steps, ...seen.steps] });
        }
    }
    return [...byKey.values()].map((row): PlanRow => {
        if (row.write?.do === "delete" && row.choice === null) {
            return { ...row, steps: [...(undone.get(row.write.item.id) ?? []), ...row.steps] };
        }
        if (row.write?.do !== "edit") {
            return row;
        }
        const { choice, key, name, steps, write } = row;
        const patch = roundedPatch(write.patch, write.item);
        return patch === null
            ? { choice, key, name, problem: { kind: "incomplete" }, steps, write: null }
            : { choice, key, name, problem: null, steps, write: { ...write, patch } };
    });
}

/** The name an account ends up with. */
const accountNamed = (write: PlanWrite | null) =>
    write?.do === "addAccount" || write?.do === "renameAccount" ? [{ name: write.name }] : [];

/** The rows that would leave two accounts with one name. */
function twins(rows: readonly { key: string; write: PlanWrite | null }[]): Set<string> {
    const seen: { name: string }[] = [];
    return new Set(
        rows.flatMap(({ key, write }) => {
            const now = accountNamed(write);
            const isTwin = now.some(({ name }) => named(name, seen).length > 0);
            seen.push(...now);
            return isTwin ? [key] : [];
        })
    );
}

type AccountRow = PlanRow & { write: Extract<PlanWrite, { do: "addAccount" }> };

export const addsAccount = (row: PlanRow): row is AccountRow => row.write?.do === "addAccount";

/** The rows of a plan, and what they were checked against. */
export interface PlanReading {
    ledger: OriPlanLedger;
    /** A free plan, which only holds so many accounts. */
    locked: boolean;
    rows: readonly PlanRow[];
}

/** Whether a new account can take the name of the brand its own was heard for. */
function canBeCalled(name: string, { key, write }: AccountRow, { ledger, locked, rows }: PlanReading): boolean {
    const others = rows.flatMap((row) => (row.key === key ? [] : accountNamed(row.write)));
    if (accountsCalled(name, ledger).length > 0 || named(name, others).length > 0) {
        return false;
    }
    // The name decides what it counts as: an app that sells in installments has a limit of its own.
    const renamed = rows.map((row) => ({
        key: row.key,
        write: row.key === key ? { ...write, name } : beyondEntries(row.write),
    }));
    return !locked || pastFreePlan(renamed, ledger).size === 0;
}

/** Turns what was asked into rows to check. Nothing here is a guess: what does not fit exactly is a problem to read. */
export function resolveOriPlan(input: OriPlanInput): PlanReading {
    const { calendar, context, ledger, locked, now, plan } = input;
    const sameName = new Map<string, number>();
    const nthOf = (name: string) => {
        const nth = sameName.get(name) ?? 0;
        sameName.set(name, nth + 1);
        return nth;
    };
    const rowsOf = (step: PlanStep, index: number): StepRow[] => {
        if (isSetupStep(step)) {
            return setupRows(step, ledger);
        }
        if (isMoneyStep(step)) {
            return moneyRows(step, index, { calendar, ledger, now, nthKey: (key) => `${key}:${nthOf(key)}` });
        }
        if (step.do !== "add") {
            return changedRows(step, index, input);
        }
        const { draft } = step;
        const spoken = draft.kind === "transfer" ? [draft.fromAccountName, draft.toAccountName] : [];
        const resolved = resolveVoiceDraft({ ...context, draft, now, zone: calendar.zone });
        const nth = nthOf(`${foldName(addedName(resolved, spoken))}:${resolved.amount}`);
        return [addedRow(resolved, spoken, nth)];
    };
    const rows = merged(plan.flatMap((step, index) => rowsOf(step, index).map((row) => ({ ...row, steps: [index] }))));
    const money = rows.map(({ choice, key, write }) => ({ choice, key, write: moneyIn(write) }));
    const problems = new Map<string, PlanProblem>(clashes(money, movedAccounts(rows.map(({ write }) => write))));
    for (const key of twins(rows)) {
        problems.set(key, { kind: "nameTaken" });
    }
    const beyond = rows.map(({ key, write }) => ({ key, write: beyondEntries(write) }));
    for (const key of locked ? pastFreePlan(beyond, ledger) : []) {
        problems.set(key, { kind: "needsPro" });
    }
    const checked = rows.map((row): PlanRow => {
        const problem = problems.get(row.key);
        return problem === undefined ? row : { ...row, problem, write: null };
    });
    const reading = { ledger, locked, rows: checked };
    return {
        ...reading,
        // Asking about a brand is asking for its name too, so one it cannot take is not asked about.
        rows: checked.map((row): PlanRow => {
            if (!addsAccount(row) || row.write.maybe === null || !row.write.misheard) {
                return row;
            }
            return canBeCalled(row.write.maybe.name, row, reading)
                ? row
                : { ...row, write: { ...row.write, maybe: null, misheard: false } };
        }),
    };
}

export type Filing = NonNullable<VoiceEntryCorrections["category"]>;

/** The categories picked by hand, by what was bought: the next sentence reads the plan again and must not lose them. */
export type PlanFilings = ReadonlyMap<string, Filing>;

export const filingKey = ({ income, merchant }: ResolvedVoiceEntry) => `${income}:${foldName(merchant)}`;

export const filedRows = (rows: readonly PlanRow[], filings: PlanFilings): PlanRow[] =>
    rows.map((row) => {
        const filing = row.problem?.kind === "needsCategory" ? filings.get(filingKey(row.problem.draft)) : undefined;
        if (row.problem?.kind !== "needsCategory" || filing === undefined) {
            return row;
        }
        const { choice, key, name, problem, steps } = row;
        const draft = { ...problem.draft, ...filing, categoryUnresolved: false };
        return { choice, key, name, problem: null, steps, write: { do: "add", draft } };
    });

export interface BrandPick {
    /** Null for none. */
    brand: Brand | null;
    /** Whoever was asked had the name heard wrong, so it is corrected too. Anyone else only changes the logo. */
    corrects: boolean;
}

/** What a look on the web said about a company. Null when it has no website anyone could confirm. */
export type CompanyBrands = ReadonlyMap<string, Brand | null>;

/** The plan with what is known by now of the companies in it, read like a brand the model gave itself. */
export const withCompanyBrands = (plan: readonly PlanStep[], brands: CompanyBrands): PlanStep[] =>
    plan.map((step) => {
        if (step.do !== "account" || step.company === undefined) {
            return step;
        }
        const brand = brands.get(step.company) ?? null;
        return brand === null ? step : { ...step, brand };
    });

/** The brands picked by hand, by row: the next sentence reads the plan again and must not lose them. */
export type PlanBrands = ReadonlyMap<string, BrandPick>;

/** What was asked the first time stands: read again, the plan may come without the guess that asked it. */
export function withBrand({ rows }: PlanReading, brands: PlanBrands, key: string, brand: Brand | null): PlanBrands {
    const row = rows.filter(addsAccount).find((candidate) => candidate.key === key);
    const corrects = brands.get(key)?.corrects ?? row?.write.misheard ?? false;
    return new Map(brands).set(key, { brand, corrects });
}

export function brandedRows(reading: PlanReading, brands: PlanBrands): readonly PlanRow[] {
    let { rows } = reading;
    for (const row of rows) {
        const pick = brands.get(row.key);
        if (pick === undefined || !addsAccount(row)) {
            continue;
        }
        const { brand, corrects } = pick;
        const { key, write } = row;
        const takesName = corrects && brand !== null && canBeCalled(brand.name, row, { ...reading, rows });
        const name = takesName ? brand.name : row.name;
        // A yes to the brand that was looked up is still that one. Any other pick has nothing to do with the company.
        const company = brand !== null && brand.domain === (write.brand ?? write.maybe)?.domain ? write.company : null;
        const picked = { ...row, name, write: { ...write, brand, company, maybe: null, misheard: false, name } };
        rows = rows.map((other) => (other.key === key ? picked : other));
    }
    return rows;
}

/** What there is to show for the company of a new account. */
export type AccountBrandState =
    /** A plain name, or a company no website was found for. */
    | { kind: "none" }
    /** Its website is being looked up on the web. */
    | { company: string; kind: "lookingUp" }
    /** The website is known and its picture is not here. `trying` until the last attempt to get it is over. */
    | { brand: Brand; kind: "noPicture"; trying: boolean }
    | { brand: Brand; kind: "found"; uri: string };

/** Null once every attempt failed, undefined while there are more to come. */
export type BrandPictures = ReadonlyMap<string, string | null | undefined>;

/** By row key, only for new accounts. One that is still a question (`maybe`) says how that brand stands. */
export function accountBrandStates(
    rows: readonly PlanRow[],
    { answers, pictures }: { answers: CompanyBrands; pictures: BrandPictures }
): ReadonlyMap<string, AccountBrandState> {
    return new Map(
        rows.filter(addsAccount).map(({ key, write }): [string, AccountBrandState] => {
            const brand = write.brand ?? write.maybe;
            if (brand !== null) {
                const uri = pictures.get(brand.domain);
                return [
                    key,
                    uri ? { brand, kind: "found", uri } : { brand, kind: "noPicture", trying: uri === undefined },
                ];
            }
            const { company } = write;
            return [key, company === null || answers.has(company) ? { kind: "none" } : { company, kind: "lookingUp" }];
        })
    );
}

/** The website of the logo a new account wears, null for none. Undefined while its brand is still a question. */
export const wornDomain = ({ write: { brand, maybe } }: AccountRow) =>
    maybe === null ? (brand?.domain ?? null) : undefined;

/** The brand a plan of one new account hangs on, which then is the whole question. */
export function onlyQuestion({ choices, rows }: ReadPlan): { brand: Brand; row: AccountRow } | null {
    const [row] = rows;
    if (row === undefined || rows.length > 1 || !addsAccount(row) || !isChosen(row, choices)) {
        return null;
    }
    return row.write.maybe === null ? null : { brand: row.write.maybe, row };
}

/** What the person can still say or pick to make the row whole. */
const LACKS: ReadonlySet<PlanProblem["kind"]> = new Set(["incomplete", "needsAccount", "needsCategory", "needsDate"]);

export const lacksAnswer = ({ problem }: PlanRow) => problem !== null && LACKS.has(problem.kind);

/** False for a plan that only says why nothing can be done, which is over once it is read. */
export const canStillSave = (rows: readonly PlanRow[]) => rows.some((row) => row.write !== null || lacksAnswer(row));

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
    const target = broughtDown(moneyIn(row.write));
    for (const other of chosen ? rows : []) {
        const isAlternative = row.choice !== null && other.choice === row.choice;
        const paysTheSame = target !== null && broughtDown(moneyIn(other.write)) === target;
        if (other.write !== null && (isAlternative || paysTheSame)) {
            next.set(other.key, false);
        }
    }
    return next.set(key, chosen);
}

/** The taps that still stand once another sentence changed the rows: a row that is sure of what it pays wins. */
export function standingChoices(rows: readonly PlanRow[], choices: PlanChoices): PlanChoices {
    const paid = new Set(
        rows.flatMap((row) => (row.choice === null && isChosen(row, choices) ? [broughtDown(moneyIn(row.write))] : []))
    );
    const next = new Map(choices);
    for (const row of rows) {
        const target = row.choice === null ? null : broughtDown(moneyIn(row.write));
        if (target !== null && paid.has(target)) {
            next.set(row.key, false);
        }
    }
    return next;
}

export function chosenWrites({ choices, rows }: ReadPlan): PlanWrite[] {
    const writes = rows.flatMap((row) => (row.write !== null && isChosen(row, choices) ? [row.write] : []));
    const deleted = new Set(writes.flatMap((write) => (write.do === "delete" ? [write.item.id] : [])));
    return writes.filter((write) => write.do !== "edit" || !deleted.has(write.item.id));
}

/** Whether everything the plan reads is still as it was when the person read it. */
export function stillReads(writes: readonly PlanWrite[], ledger: OriPlanLedger, locked: boolean) {
    const beyond = writes.map((write, index) => ({ key: String(index), write: beyondEntries(write) }));
    if (locked && pastFreePlan(beyond, ledger).size > 0) {
        return false;
    }
    if (twins(writes.map((write, index) => ({ key: String(index), write }))).size > 0) {
        return false;
    }
    const money = writes.map((write, index) => ({ choice: null, key: String(index), write: moneyIn(write) }));
    if (clashes(money, movedAccounts(writes)).size > 0) {
        return false;
    }
    const { accounts, categoriesById, items, parts } = ledger;
    const byId = new Map(items.map((item) => [item.id, item]));
    const open = new Set(accounts.flatMap(({ archivedAt, id }) => (archivedAt === null ? [id] : [])));
    const accountLives = (id: string | null | undefined) => id == null || open.has(id);
    const categoryLives = (id: string | null | undefined) => id == null || categoriesById.has(id);
    return writes.every((write) => {
        if (isSetupWrite(write)) {
            return setupStillReads(write, ledger);
        }
        if (!isEntryWrite(write)) {
            return moneyStillReads(write, ledger);
        }
        if (write.do === "add") {
            const { draft } = write;
            return draft.kind === "transfer"
                ? accountLives(draft.fromAccount?.id) && accountLives(draft.toAccount?.id)
                : accountLives(draft.accountId) && categoryLives(draft.categoryId);
        }
        const { item } = write;
        if (JSON.stringify(byId.get(item.id)) !== JSON.stringify(item)) {
            return false;
        }
        if (write.do === "delete") {
            return true;
        }
        const { accountId, amount, categoryId, currency } = write.patch;
        const splitChanges = [amount, categoryId, currency].some((value) => value !== undefined);
        return accountLives(accountId) && categoryLives(categoryId) && !(splitChanges && parts.has(item.id));
    });
}
