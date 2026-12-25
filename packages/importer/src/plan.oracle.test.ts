import { deviceOffset } from "@outlayr/money/ledger-zone";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
/**
 * Owns the plan an import writes: every kept source entry once with its booked amount, direction and day, each
 * recorded transfer once, and each new account opened on the source's stated balance. Limits are on each property.
 */
import * as fc from "fast-check";
import { describe } from "vite-plus/test";

import { analyzeSnapshot } from "./analysis";
import { defaultChoices } from "./defaults";
import { buildImportPlan, skipMatchCount } from "./plan";
import type {
    ImportChoices,
    ImportPlan,
    ImportSnapshot,
    OutlayrLedgerState,
    SourceAccount,
    SourceEntry,
    SourceTransfer,
} from "./types";

type StartKind = ImportChoices["start"]["kind"];

interface AccountSpec {
    title: number;
    currency: number;
    hasStored: boolean;
    stored: number;
    hasOpening: boolean;
    opening: number;
    hidden: boolean;
}

interface EntrySpec {
    account: number;
    orphanRoll: number;
    income: boolean;
    cents: number;
    day: number;
    skew: number;
    foreign: boolean;
    foreignCurrency: number;
    foreignCents: number | null;
    echo: boolean;
    note: string;
    withDefault: boolean;
}

interface TransferSpec {
    ends: "both" | "from" | "to";
    from: number;
    to: number;
    cents: number;
    otherCents: number;
    day: number;
}

interface ExtraSpec {
    day: number;
    cents: number;
    income: boolean;
    currency: number;
}

interface Spec {
    defaultCurrency: number;
    accounts: AccountSpec[];
    entries: EntrySpec[];
    transfers: TransferSpec[];
    extras: ExtraSpec[];
    start: StartKind;
    pairs: boolean;
    skipFirst: boolean;
}

const CURRENCIES = ["USD", "VES", "EUR"] as const;
const TITLES = ["Cash", "cash", "Bank"] as const;
const DAY_COUNT = 60;
const HOUR_MS = 3_600_000;

const cents = fc.oneof(fc.constantFrom(100, 250, 500, 1999), fc.integer({ min: 1, max: 200_000 }));
const dayArb = fc.integer({ min: 0, max: DAY_COUNT });
const currencyIndex = fc.integer({ min: 0, max: CURRENCIES.length - 1 });

// Only the balance law counts one-sided movements. Only the row law judges
// the face of a foreign entry without a positive account amount.
function specArbitrary(law: "balance" | "rows" | "transfers"): fc.Arbitrary<Spec> {
    const endpoints =
        law === "balance" ? fc.constantFrom<TransferSpec["ends"]>("both", "from", "to") : fc.constant("both" as const);
    return fc.record({
        accounts: fc.array(
            fc.record({
                currency: currencyIndex,
                hasOpening: fc.boolean(),
                hasStored: fc.boolean(),
                hidden: fc.boolean(),
                opening: fc.integer({ min: -50_000, max: 50_000 }),
                stored: fc.integer({ min: -100_000, max: 1_000_000 }),
                title: fc.integer({ min: 0, max: TITLES.length - 1 }),
            }),
            { maxLength: 4, minLength: 1 }
        ),
        defaultCurrency: currencyIndex,
        entries: fc.array(
            fc.record({
                account: fc.nat(5),
                cents,
                day: dayArb,
                echo: fc.boolean(),
                foreign: fc.boolean(),
                foreignCents: law === "rows" ? fc.oneof(cents, fc.constantFrom(0, null)) : cents,
                foreignCurrency: currencyIndex,
                income: fc.boolean(),
                note: fc.constantFrom("", " x "),
                orphanRoll: fc.integer({ min: 0, max: 9 }),
                skew: fc.integer({ min: 0, max: 3 }),
                withDefault: fc.boolean(),
            }),
            { maxLength: 8 }
        ),
        extras: fc.array(fc.record({ cents, currency: currencyIndex, day: dayArb, income: fc.boolean() }), {
            maxLength: 3,
        }),
        pairs: fc.boolean(),
        skipFirst: fc.boolean(),
        start: fc.constantFrom<StartKind>("all", "cutoff", "skipMatches"),
        transfers: fc.array(
            fc.record({ cents, day: dayArb, ends: endpoints, from: fc.nat(5), otherCents: cents, to: fc.nat(5) }),
            {
                maxLength: 3,
            }
        ),
    });
}

function dayString(index: number): string {
    return new Date(Date.UTC(2024, 0, 1 + index)).toISOString().slice(0, 10);
}

function localNoon(index: number): number {
    return new Date(2024, 0, 1 + index, 12).getTime();
}

function localDayOf(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const dayOfMonth = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${dayOfMonth}`;
}

// A finite epoch outside the Date range still has a source calendar day.
const SKEW_MS = [0, 36 * HOUR_MS, -30 * HOUR_MS, 9e15] as const;

interface Resolved {
    spec: Spec;
    snapshot: ImportSnapshot;
    ledger: OutlayrLedgerState;
    ledgerDays: string[];
}

function resolve(spec: Spec, includeUsdFaces = false): Resolved {
    const accounts: SourceAccount[] = spec.accounts.map((account, index) => {
        const source: SourceAccount = {
            currency: CURRENCIES[account.currency] ?? "USD",
            hidden: account.hidden && index > 0,
            mmColor: null,
            mmIcon: null,
            position: index,
            removed: false,
            storedBalance: account.hasStored ? account.stored / 100 : null,
            title: TITLES[account.title] ?? "Cash",
            uid: `a${index}`,
        };
        if (account.hasStored && account.hasOpening) {
            source.openingBalance = account.opening / 100;
            source.openingDay = "2023-12-01";
        }
        return source;
    });
    const entries: SourceEntry[] = spec.entries.map((entry, index) => {
        const account = entry.account % accounts.length;
        const owner = accounts[account];
        const orphan = entry.orphanRoll === 0 || owner == null;
        const foreignCurrency = CURRENCIES[entry.foreignCurrency] ?? "USD";
        const foreign =
            !orphan &&
            entry.foreign &&
            (includeUsdFaces || owner.currency !== "USD") &&
            foreignCurrency !== owner.currency;
        const fallbackCurrency = orphan ? (CURRENCIES[spec.defaultCurrency] ?? "USD") : owner.currency;
        const currency = foreign ? foreignCurrency : fallbackCurrency;
        const accountAmount = foreign && entry.foreignCents != null ? entry.foreignCents / 100 : null;
        return {
            accountAmount,
            accountUid: orphan ? null : `a${account}`,
            amount: entry.cents / 100,
            categoryUid: null,
            createdAt: localNoon(entry.day) + (SKEW_MS[entry.skew] ?? 0),
            currency,
            day: dayString(entry.day),
            defaultAmount: entry.withDefault && !foreign ? entry.cents / 100 : null,
            income: entry.income,
            note: entry.note,
            uid: `e${index}`,
        };
    });
    const transfers: SourceTransfer[] =
        accounts.length < 2
            ? []
            : spec.transfers.map((transfer, index) => {
                  const fromIndex = transfer.from % accounts.length;
                  const toRaw = transfer.to % accounts.length;
                  const toIndex = toRaw === fromIndex ? (toRaw + 1) % accounts.length : toRaw;
                  const from = accounts[fromIndex];
                  const to = accounts[toIndex];
                  const fromCurrency = from?.currency ?? "USD";
                  const toCurrency = to?.currency ?? "USD";
                  return {
                      createdAt: localNoon(transfer.day),
                      day: dayString(transfer.day),
                      fromAccountUid: transfer.ends === "to" ? null : (from?.uid ?? null),
                      fromAmount: transfer.cents / 100,
                      fromCurrency,
                      note: "T",
                      toAccountUid: transfer.ends === "from" ? null : (to?.uid ?? null),
                      toAmount: (fromCurrency === toCurrency ? transfer.cents : transfer.otherCents) / 100,
                      toCurrency,
                      uid: `t${index}`,
                  };
              });
    const ledgerRows: { day: number; amount: number; currency: string; income: boolean }[] = spec.extras.map(
        (extra) => ({
            amount: extra.cents / 100,
            currency: CURRENCIES[extra.currency] ?? "USD",
            day: extra.day,
            income: extra.income,
        })
    );
    for (const [index, entry] of spec.entries.entries()) {
        const source = entries[index];
        if (entry.echo && source != null) {
            const face = bookedFace(source, accounts);
            ledgerRows.push({ amount: face.amount, currency: face.currency, day: entry.day, income: source.income });
        }
    }
    return {
        ledger: {
            accounts: [],
            budgetCategoryIds: [],
            categories: [],
            currency: "USD",
            currencyChosen: true,
            entries: ledgerRows.map((row) => ({
                accountId: null,
                amount: row.amount,
                currency: row.currency,
                date: localNoon(row.day),
                income: row.income,
            })),
            offsetAt: deviceOffset,
            presetLabel: (preset) => preset,
        },
        ledgerDays: ledgerRows.map((row) => dayString(row.day)),
        snapshot: {
            accounts,
            categories: [],
            defaultCurrency: CURRENCIES[spec.defaultCurrency] ?? "USD",
            entries,
            reminderCount: 0,
            removedEntryCount: 0,
            transfers,
            unreadRowCount: 0,
            version: 1,
        },
        spec,
    };
}

/** A foreign entry on a non-USD account is booked at what the account was charged. */
function bookedFace(entry: SourceEntry, accounts: readonly SourceAccount[]): { amount: number; currency: string } {
    const account = accounts.find((candidate) => candidate.uid === entry.accountUid);
    if (
        account != null &&
        account.currency !== "USD" &&
        entry.currency !== account.currency &&
        entry.accountAmount != null &&
        entry.accountAmount > 0
    ) {
        return { amount: entry.accountAmount, currency: account.currency };
    }
    return { amount: entry.amount, currency: entry.currency };
}

interface MoneyRow {
    account: string | null;
    cents: number;
    currency: string;
    day: string;
    income: boolean;
}

interface TransferRow {
    day: string;
    fromAccount: string;
    fromCents: number;
    fromCurrency: string;
    note: string;
    toAccount: string;
    toCents: number;
    toCurrency: string;
}

interface AccountRow {
    currency: string;
    existingId: string | null;
    expectedCents: number | null;
    initialCents: number;
    key: string;
}

interface Written {
    accounts: AccountRow[];
    entries: MoneyRow[];
    transfers: TransferRow[];
}

type Targets = Record<string, { accountId?: string; kind: string; intoUid?: string }>;

function toCents(amount: number): number {
    return Math.round(amount * 100);
}

function writtenOf(plan: ImportPlan): Written {
    return {
        accounts: plan.accounts.map((account) => ({
            currency: account.currency,
            existingId: account.existingId,
            expectedCents: account.expectedBalance == null ? null : toCents(account.expectedBalance),
            initialCents: toCents(account.initialBalance),
            key: account.key,
        })),
        entries: plan.entries.map((entry) => ({
            account: entry.accountKey,
            cents: toCents(entry.amount),
            currency: entry.currency,
            day: localDayOf(entry.date),
            income: entry.income,
        })),
        transfers: plan.transfers.map((transfer) => ({
            day: localDayOf(transfer.date),
            fromAccount: transfer.fromAccountKey,
            fromCents: toCents(transfer.fromAmount),
            fromCurrency: transfer.fromCurrency,
            note: transfer.note,
            toAccount: transfer.toAccountKey,
            toCents: toCents(transfer.toAmount),
            toCurrency: transfer.toCurrency,
        })),
    };
}

interface RunInputs {
    choices: Targets;
    overlap: boolean;
    matches: number;
}

function planOf(resolved: Resolved, start: StartKind): { inputs: RunInputs; plan: ImportPlan } {
    const analysis = analyzeSnapshot(resolved.snapshot, resolved.ledger);
    const base = defaultChoices(resolved.snapshot, analysis, resolved.ledger);
    const canSkipFirst =
        !resolved.snapshot.transfers.some((t) => t.fromAccountUid === "a0" || t.toAccountUid === "a0") &&
        !Object.values(base.accounts).some((target) => target.kind === "merge" && target.intoUid === "a0");
    const accounts: ImportChoices["accounts"] =
        resolved.spec.skipFirst && canSkipFirst ? { ...base.accounts, a0: { kind: "skip" } } : base.accounts;
    const choices: ImportChoices = { ...base, accounts, pairsAsTransfers: resolved.spec.pairs, start: { kind: start } };
    return {
        inputs: {
            choices: accounts,
            matches: skipMatchCount(resolved.snapshot, analysis, choices, resolved.ledger),
            overlap: analysis.overlap != null,
        },
        plan: buildImportPlan(resolved.snapshot, analysis, choices, resolved.ledger),
    };
}

function landing(uid: string | null, choices: Targets): string | null {
    let current = uid;
    const seen = new Set<string>();
    while (current != null) {
        const choice = choices[current];
        if (choice == null || choice.kind === "skip" || seen.has(current)) {
            return null;
        }
        if (choice.kind === "merge") {
            seen.add(current);
            current = choice.intoUid ?? null;
            continue;
        }
        return current;
    }
    return null;
}

function cutoffDay(resolved: Resolved): string | null {
    const days = [
        ...resolved.snapshot.entries.map((entry) => entry.day),
        ...resolved.snapshot.transfers.map((transfer) => transfer.day),
    ].sort();
    const [first] = days;
    const last = days.at(-1);
    if (first == null || last == null) {
        return null;
    }
    return resolved.ledgerDays.filter((ledgerDay) => ledgerDay >= first && ledgerDay <= last).sort()[0] ?? null;
}

function keyOf(day: string, amountCents: number, currency: string, income: boolean): string {
    return `${day}|${amountCents}|${currency}|${income ? "in" : "out"}`;
}

/** The source entries a start choice leaves out. */
function droppedUids(resolved: Resolved, choices: Targets, start: StartKind): Set<string> {
    const dropped = new Set<string>();
    const from = cutoffDay(resolved);
    if (from == null || start === "all") {
        return dropped;
    }
    const { entries, accounts } = resolved.snapshot;
    if (start === "cutoff") {
        for (const entry of entries) {
            if (entry.day >= from) {
                dropped.add(entry.uid);
            }
        }
        return dropped;
    }
    const claimed = new Set<string>();
    for (const choice of Object.values(choices)) {
        if (choice.kind === "existing" && choice.accountId != null) {
            claimed.add(choice.accountId);
        }
    }
    const held = new Map<string | null, Map<string, number>>();
    for (const [index, ledgerDay] of resolved.ledgerDays.entries()) {
        const row = resolved.ledger.entries[index];
        if (row == null || ledgerDay < from) {
            continue;
        }
        const pool = row.accountId != null && claimed.has(row.accountId) ? row.accountId : null;
        const key = keyOf(ledgerDay, toCents(row.amount), row.currency, row.income);
        const counts = held.get(pool) ?? new Map<string, number>();
        counts.set(key, (counts.get(key) ?? 0) + 1);
        held.set(pool, counts);
    }
    const candidates = new Map<string | null, Map<string, SourceEntry[]>>();
    for (const entry of entries) {
        if (entry.accountUid != null && landing(entry.accountUid, choices) == null) {
            continue;
        }
        const landed = entry.accountUid == null ? null : landing(entry.accountUid, choices);
        const target = landed == null ? undefined : choices[landed];
        const pool = target?.kind === "existing" && target.accountId != null ? target.accountId : null;
        const face = bookedFace(entry, accounts);
        const key = keyOf(entry.day, toCents(face.amount), face.currency, entry.income);
        if (entry.day < from || !held.get(pool)?.has(key)) {
            continue;
        }
        const pooled = candidates.get(pool) ?? new Map<string, SourceEntry[]>();
        pooled.set(key, [...(pooled.get(key) ?? []), entry]);
        candidates.set(pool, pooled);
    }
    for (const uid of matchUids(held, candidates)) {
        dropped.add(uid);
    }
    return dropped;
}

function matchUids(
    held: ReadonlyMap<string | null, Map<string, number>>,
    candidates: ReadonlyMap<string | null, Map<string, SourceEntry[]>>
): Set<string> {
    const matched = new Set<string>();
    for (const [pool, pooled] of candidates) {
        const counts = held.get(pool);
        for (const [key, list] of pooled) {
            const count = counts?.get(key) ?? 0;
            const sameAccount = new Set(list.map((entry) => entry.accountUid)).size === 1;
            if (list.length <= count || sameAccount) {
                for (const entry of list.slice(0, count)) {
                    matched.add(entry.uid);
                }
            }
        }
    }
    return matched;
}

function expectedRows(resolved: Resolved, inputs: RunInputs, start: StartKind): MoneyRow[] {
    const dropped = droppedUids(resolved, inputs.choices, start);
    return resolved.snapshot.entries
        .filter((entry) => !dropped.has(entry.uid))
        .map((entry) => {
            const face = bookedFace(entry, resolved.snapshot.accounts);
            return {
                account: landing(entry.accountUid, inputs.choices),
                cents: toCents(face.amount),
                currency: face.currency,
                day: entry.day,
                income: entry.income,
            };
        });
}

function expandedRows(written: Written): MoneyRow[] {
    const rows = [...written.entries];
    for (const transfer of written.transfers) {
        if (transfer.note === "") {
            rows.push(
                {
                    account: transfer.fromAccount,
                    cents: transfer.fromCents,
                    currency: transfer.fromCurrency,
                    day: transfer.day,
                    income: false,
                },
                {
                    account: transfer.toAccount,
                    cents: transfer.toCents,
                    currency: transfer.toCurrency,
                    day: transfer.day,
                    income: true,
                }
            );
        }
    }
    return rows;
}

function sortedJson(values: readonly unknown[]): string[] {
    return values.map((value) => JSON.stringify(value)).sort();
}

function expectedTransfers(resolved: Resolved, inputs: RunInputs, start: StartKind): TransferRow[] {
    const from = start === "cutoff" ? cutoffDay(resolved) : null;
    const rows: TransferRow[] = [];
    for (const transfer of resolved.snapshot.transfers) {
        const fromAccount = landing(transfer.fromAccountUid, inputs.choices);
        const toAccount = landing(transfer.toAccountUid, inputs.choices);
        if (
            (from != null && transfer.day >= from) ||
            fromAccount == null ||
            toAccount == null ||
            fromAccount === toAccount
        ) {
            continue;
        }
        rows.push({
            day: transfer.day,
            fromAccount,
            fromCents: toCents(transfer.fromAmount),
            fromCurrency: transfer.fromCurrency,
            note: "T",
            toAccount,
            toCents: toCents(transfer.toAmount),
            toCurrency: transfer.toCurrency,
        });
    }
    return rows;
}

function statedBalances(resolved: Resolved, inputs: RunInputs) {
    const totals = new Map<string, number>();
    for (const account of resolved.snapshot.accounts) {
        const target = landing(account.uid, inputs.choices);
        if (target != null && account.storedBalance != null && inputs.choices[target]?.kind === "new") {
            totals.set(target, (totals.get(target) ?? 0) + toCents(account.storedBalance));
        }
    }
    return Array.from(totals, ([key, stated]) => ({
        key,
        stated,
        currency: resolved.snapshot.accounts.find((source) => source.uid === key)?.currency,
    }));
}

function endingCents(written: Written, account: AccountRow): number {
    let balance = account.initialCents;
    for (const entry of written.entries) {
        if (entry.account === account.key) {
            balance += entry.income ? entry.cents : -entry.cents;
        }
    }
    for (const transfer of written.transfers) {
        if (transfer.fromAccount === account.key) {
            balance -= transfer.fromCents;
        }
        if (transfer.toAccount === account.key) {
            balance += transfer.toCents;
        }
    }
    return balance;
}

// A movement in another currency cannot add to this balance, so its presence alone breaks the law.
function movementCurrencies(written: Written, account: AccountRow): string[] {
    const currencies = new Set<string>();
    for (const entry of written.entries) {
        if (entry.account === account.key) {
            currencies.add(entry.currency);
        }
    }
    for (const transfer of written.transfers) {
        if (transfer.fromAccount === account.key) {
            currencies.add(transfer.fromCurrency);
        }
        if (transfer.toAccount === account.key) {
            currencies.add(transfer.toCurrency);
        }
    }
    return [...currencies].filter((currency) => currency !== account.currency);
}

const STATES = [
    "merged accounts",
    "cutoff",
    "pair",
    "foreign booked",
    "recorded transfer",
    "matches",
    "skipped account",
    "duplicate candidates",
    "partial pair",
    "zero gap",
    "merged transfer",
] as const;

function reached(resolved: Resolved, inputs: RunInputs, written: Written, start: StartKind): string[] {
    const states: string[] = [];
    if (Object.values(inputs.choices).some((choice) => choice.kind === "merge")) {
        states.push("merged accounts");
    }
    if (start === "cutoff" && inputs.overlap) {
        states.push("cutoff");
    }
    if (written.transfers.some((transfer) => transfer.note === "")) {
        states.push("pair");
    }
    if (
        resolved.snapshot.entries.some((row) => bookedFace(row, resolved.snapshot.accounts).currency !== row.currency)
    ) {
        states.push("foreign booked");
    }
    if (written.transfers.some((transfer) => transfer.note === "T")) {
        states.push("recorded transfer");
    }
    if (start === "skipMatches" && inputs.matches > 0) {
        states.push("matches");
    }
    const { entries, transfers, accounts } = resolved.snapshot;
    if (entries.some((row) => row.accountUid != null && inputs.choices[row.accountUid]?.kind === "skip")) {
        states.push("skipped account");
    }
    if (start === "skipMatches") {
        const keys = entries.map((row) => keyOf(row.day, toCents(row.amount), row.currency, row.income));
        if (new Set(keys).size < keys.length) {
            states.push("duplicate candidates");
        }
        const dropped = droppedUids(resolved, inputs.choices, start);
        if (
            resolved.spec.pairs &&
            entries.some(
                (out) =>
                    !out.income &&
                    out.defaultAmount != null &&
                    entries.some(
                        (incoming) =>
                            incoming.income &&
                            incoming.day === out.day &&
                            incoming.defaultAmount === out.defaultAmount &&
                            dropped.has(out.uid) !== dropped.has(incoming.uid)
                    )
            )
        ) {
            states.push("partial pair");
        }
    }
    if (
        accounts.some(
            (a) =>
                a.openingBalance != null &&
                a.openingBalance === a.storedBalance &&
                !entries.some((row) => row.accountUid === a.uid) &&
                transfers.length === 0
        )
    ) {
        states.push("zero gap");
    }
    if (
        transfers.some((t) => {
            const from = landing(t.fromAccountUid, inputs.choices);
            return from != null && from === landing(t.toAccountUid, inputs.choices);
        })
    ) {
        states.push("merged transfer");
    }
    if (transfers.some((t) => t.fromAccountUid == null || t.toAccountUid == null)) {
        states.push("one-sided movement");
    }
    if (entries.some((row) => row.accountAmount === 0)) {
        states.push("zero account amount");
    }
    return states;
}

interface Trace {
    inputs: RunInputs;
    written: Written;
}

function readTrace(observations: readonly { checkpoint: string; value: unknown }[]): Trace | null {
    const inputs = observations.find((entry) => entry.checkpoint === "inputs")?.value as RunInputs | undefined;
    const written = observations.find((entry) => entry.checkpoint === "written")?.value as Written | undefined;
    return inputs == null || written == null ? null : { inputs, written };
}

const account = (overrides: Partial<AccountSpec> = {}): AccountSpec => ({
    currency: 0,
    hasOpening: false,
    hasStored: true,
    hidden: false,
    opening: 0,
    stored: 5000,
    title: 2,
    ...overrides,
});

const entry = (overrides: Partial<EntrySpec> = {}): EntrySpec => ({
    account: 0,
    cents: 1000,
    day: 10,
    echo: false,
    foreign: false,
    foreignCents: 100,
    foreignCurrency: 1,
    income: false,
    note: "",
    orphanRoll: 5,
    skew: 0,
    withDefault: false,
    ...overrides,
});

const backup = (overrides: Partial<Spec>): Spec => ({
    accounts: [account({ title: 0 }), account()],
    defaultCurrency: 0,
    entries: [],
    extras: [],
    pairs: false,
    skipFirst: false,
    start: "all",
    transfers: [],
    ...overrides,
});

const CONSTRUCTED = [
    {
        build: () =>
            backup({
                extras: [{ cents: 700, currency: 0, day: 10, income: false }],
                start: "cutoff",
                transfers: [
                    { cents: 601, day: 9, ends: "both", from: 0, otherCents: 601, to: 1 },
                    { cents: 602, day: 10, ends: "both", from: 0, otherCents: 602, to: 1 },
                ],
            }),
        enters: ["cutoff", "recorded transfer"],
        name: "a cutoff keeps the previous day's transfer and drops the one on the boundary",
    },
    {
        build: () =>
            backup({
                accounts: [account(), account()],
                entries: [entry({ withDefault: true }), entry({ account: 1, withDefault: true, income: true })],
                pairs: false,
            }),
        enters: ["merged accounts"],
        name: "pairing switched off for opposite entries merging into one account",
    },
    {
        build: () =>
            backup({
                accounts: [account(), account()],
                transfers: [{ cents: 657, day: 4, ends: "both", from: 0, otherCents: 657, to: 1 }],
            }),
        enters: ["merged transfer"],
        name: "both ends of a recorded transfer merge into the same account",
    },
    {
        build: () =>
            backup({
                entries: [
                    entry({ day: 1, cents: 75, account: 1 }),
                    entry({ withDefault: true }),
                    entry({ account: 1, income: true, withDefault: true }),
                ],
                pairs: true,
            }),
        enters: ["pair"],
        name: "an unrelated earlier entry cannot substitute for either end of a pair",
    },
    {
        build: () =>
            backup({
                accounts: [account({ hasOpening: true, opening: 5000 }), account({ hasStored: false })],
            }),
        enters: ["zero gap"],
        name: "the opening alone already equals the stated balance",
    },
    {
        build: () =>
            backup({
                skipFirst: true,
                start: "skipMatches",
                pairs: true,
                entries: [
                    entry({ echo: true, withDefault: true }),
                    entry({ account: 1, withDefault: true }),
                    entry({ account: 1, income: true, withDefault: true }),
                ],
            }),
        enters: ["skipped account"],
        name: "a skipped account cannot consume a voucher or carry a pair",
    },
    {
        build: () =>
            backup({
                start: "skipMatches",
                entries: [
                    entry({ echo: true }),
                    entry(),
                    entry({ account: 1 }),
                    entry({ day: 11, echo: true }),
                    entry({ day: 11, account: 1, echo: true }),
                    entry({ day: 12, echo: true }),
                    entry({ day: 12 }),
                    entry({ day: 12, income: true }),
                ],
            }),
        enters: ["duplicate candidates", "matches"],
        name: "short and exact voucher pools across accounts and within one",
    },
    {
        build: () =>
            backup({
                start: "skipMatches",
                pairs: true,
                entries: [
                    entry({ echo: true, withDefault: true }),
                    entry({ account: 1, income: true, withDefault: true }),
                    entry({ day: 11, withDefault: true }),
                    entry({ day: 11, account: 1, income: true, echo: true, withDefault: true }),
                ],
            }),
        enters: ["partial pair", "matches"],
        name: "only one end of each pair has a voucher",
    },
    {
        build: () =>
            backup({
                accounts: [account({ title: 0 }), account({ currency: 1 })],
                start: "skipMatches",
                entries: [entry({ day: 5, skew: 3 }), entry({ day: 10, echo: true }), entry({ day: 10, account: 1 })],
                extras: [{ cents: 1000, day: 3, currency: 0, income: false }],
            }),
        enters: ["matches"],
        name: "the voucher has the same amount and direction in only one currency",
    },
    {
        build: () =>
            backup({
                accounts: [account({ title: 0 }), account({ currency: 1 }), account({ currency: 1, hasStored: false })],
                entries: [entry({ account: 2, cents: 501, skew: 3 })],
                transfers: [{ cents: 500, day: 3, ends: "both", from: 0, otherCents: 19_500, to: 2 }],
            }),
        enters: ["merged accounts", "recorded transfer"],
        name: "a blank member contributes both an expense and the converted transfer amount",
    },

    {
        build: (base: Spec): Spec => ({
            ...base,
            skipFirst: false,
            accounts: [account({ title: 0 }), account({ opening: 700, hasOpening: true, stored: 1200, title: 0 })],
            entries: [entry({ cents: 300 }), entry({ account: 1, cents: 450, income: true, day: 12 })],
            pairs: false,
            start: "all",
            transfers: [],
        }),
        enters: ["merged accounts"],
        name: "two accounts with one title and stated balances merge",
    },
    {
        build: (base: Spec): Spec => ({
            ...base,
            skipFirst: false,
            accounts: [account()],
            entries: [entry({ day: 5 }), entry({ day: 20, income: true })],
            extras: [{ cents: 777, currency: 0, day: 10, income: false }],
            pairs: false,
            start: "cutoff",
            transfers: [],
        }),
        enters: ["cutoff"],
        name: "a ledger entry mid-backup cuts the backup at its day",
    },
    {
        build: (base: Spec): Spec => ({
            ...base,
            skipFirst: false,
            accounts: [account({ title: 0 }), account({ title: 2 })],
            entries: [
                entry({ cents: 2500, withDefault: true }),
                entry({ account: 1, cents: 2500, income: true, withDefault: true }),
            ],
            extras: [],
            pairs: true,
            start: "all",
            transfers: [],
        }),
        enters: ["pair"],
        name: "an uncategorized expense and income of one amount become a transfer",
    },
    {
        build: (base: Spec): Spec => ({
            ...base,
            skipFirst: false,
            accounts: [account({ currency: 1, stored: 150_000 })],
            entries: [entry({ account: 0, cents: 1500, foreign: true, foreignCents: 150_000, foreignCurrency: 0 })],
            extras: [],
            pairs: false,
            start: "all",
            transfers: [],
        }),
        enters: ["foreign booked"],
        name: "a dollar entry on a bolivar account is booked in bolivars",
    },
    {
        build: (base: Spec): Spec => ({
            ...base,
            skipFirst: false,
            accounts: [account({ title: 0, stored: 10_000 }), account({ title: 2, stored: 0 })],
            entries: [entry({ cents: 2000, income: true })],
            extras: [],
            pairs: false,
            start: "all",
            transfers: [{ cents: 4000, day: 11, ends: "both", from: 0, otherCents: 4000, to: 1 }],
        }),
        enters: ["recorded transfer"],
        name: "a transfer between two accounts is written with both amounts",
    },
    {
        build: (base: Spec): Spec => ({
            ...base,
            skipFirst: false,
            accounts: [account({ title: 0 })],
            entries: [entry({ cents: 999, echo: true }), entry({ cents: 999, echo: true, income: true })],
            extras: [],
            pairs: false,
            start: "skipMatches",
            transfers: [],
        }),
        enters: ["matches"],
        name: "ledger entries that echo source entries are skipped",
    },
] as const;

const histories = {
    constructed: CONSTRUCTED,
    fixedSeeds: [1],
    runs: 120,
    states: STATES,
};

function drive(resolved: Resolved, observe: (checkpoint: string, value: unknown) => void): void {
    const { start } = resolved.spec;
    let run: Trace;
    try {
        const { inputs, plan } = planOf(resolved, start);
        run = { inputs, written: writtenOf(plan) };
    } catch (error) {
        observe("error", String(error));
        return;
    }
    observe("inputs", run.inputs);
    observe("written", run.written);
    for (const state of reached(resolved, run.inputs, run.written, start)) {
        observe("reach", state);
    }
}

describe("import plan oracle", () => {
    oracleProperty({
        calibrations: [
            {
                corrupt: (trace) =>
                    trace.map((observation) =>
                        observation.checkpoint === "written"
                            ? { ...observation, value: { ...(observation.value as Written), accounts: [] } }
                            : observation
                    ),
                history: { constructed: "the opening alone already equals the stated balance" },
                law: "balance lands",
                name: "an account with no gap disappears",
            },
            {
                corrupt: (trace) =>
                    trace.map((observation) => {
                        if (observation.checkpoint !== "written") {
                            return observation;
                        }
                        const written = observation.value as Written;
                        return {
                            ...observation,
                            value: {
                                ...written,
                                accounts: written.accounts.map((row) => ({
                                    ...row,
                                    initialCents: row.initialCents + 1,
                                })),
                            },
                        };
                    }),
                history: { constructed: "two accounts with one title and stated balances merge" },
                law: "balance lands",
                name: "an opening balance one cent off",
            },
        ],
        check: (_, observations, expected: ReturnType<typeof statedBalances>) => {
            const trace = readTrace(observations);
            if (trace == null) {
                return violation("written", String(observations[0]?.value), "balance lands");
            }
            // Start from the owed accounts. Iterating only the plan would let a missing account pass.
            for (const { key, stated, currency } of expected) {
                const actual = trace.written.accounts
                    .filter((row) => row.key === key)
                    .map((row) => ({
                        currency: row.currency,
                        ending: endingCents(trace.written, row),
                        foreignMovements: movementCurrencies(trace.written, row),
                        existingId: row.existingId,
                        stated: row.expectedCents,
                    }));
                const verdict = differs(`ending balance of ${key}`, "balance lands", actual, [
                    { currency, ending: stated, existingId: null, foreignMovements: [], stated },
                ]);
                if (verdict != null) {
                    return verdict;
                }
            }
            return pass;
        },
        driver: drive,
        histories: {
            ...histories,
            arbitrary: specArbitrary("balance"),
            states: [...STATES, "one-sided movement"],
            constructed: [
                ...CONSTRUCTED,
                {
                    build: () =>
                        backup({
                            transfers: [
                                { cents: 255, day: 11, ends: "from", from: 0, otherCents: 255, to: 1 },
                                { cents: 430, day: 12, ends: "to", from: 0, otherCents: 430, to: 1 },
                            ],
                        }),
                    enters: ["one-sided movement"],
                    name: "an incoming and an outgoing transfer each have only one account",
                },
            ],
        },
        id: "import-plan-balance-lands",
        law: {
            authority:
                "packages/importer/src/plan.test.ts 'opens a new account at its opening balance with no balance gap'; apps/native/src/domain/app-import/stated-balance.test.ts 'makes a gap and an opening balance that lands the account on the stated balance'; commit 36ed63958 'land Money Manager accounts on their real balance after a cutoff'; packages/importer/src/types.ts PlannedAccount.expectedBalance 'the folded source balance travels with the account'",
            limits: "Entries in a foreign currency without an account amount, removed accounts, existing Outlayr accounts and switched-off balance matching are outside the domain. A blank-stated member's own opening balance is not generated. Transfers between merged accounts with unequal amounts (a fee) are not generated.",
            statement:
                "For every backup, every start choice and every pair setting, each new account that has a stated source balance (summed over the accounts merged into it) opens so that its opening balance plus the entries and transfers the plan writes on it ends at that stated balance.",
        },
        model: (resolved, trace) => {
            const read = readTrace(trace);
            return read == null ? [] : statedBalances(resolved, read.inputs);
        },
        owns: ["src/plan.ts#buildImportPlan"],
        resolve: (spec: Spec) => resolve(spec),
        work: { ratio: 1 },
    });

    oracleProperty({
        calibrations: [
            {
                corrupt: (trace) =>
                    trace.map((observation) => {
                        if (observation.checkpoint !== "written") {
                            return observation;
                        }
                        const written = observation.value as Written;
                        return { ...observation, value: { ...written, entries: written.entries.slice(1) } };
                    }),
                history: { constructed: "two accounts with one title and stated balances merge" },
                law: "rows land once",
                name: "the first written entry lost",
            },
        ],
        check: (_, observations, expected: ReturnType<typeof expectedRows>) => {
            const trace = readTrace(observations);
            if (trace == null) {
                return violation("written", String(observations[0]?.value), "rows land once");
            }
            const want = sortedJson(expected);
            const got = sortedJson(expandedRows(trace.written));
            return differs("written money rows", "rows land once", got, want) ?? pass;
        },
        driver: drive,
        histories: {
            ...histories,
            arbitrary: specArbitrary("rows"),
            states: [...STATES, "zero account amount"],
            constructed: [
                ...CONSTRUCTED,
                {
                    build: () =>
                        backup({
                            accounts: [account({ currency: 0 }), account({ currency: 1 })],
                            entries: [
                                entry({ foreign: true }),
                                entry({ account: 1, foreign: true, foreignCurrency: 0, foreignCents: 0 }),
                                entry({ account: 1, foreign: true, foreignCurrency: 0, foreignCents: null }),
                            ],
                        }),
                    enters: ["zero account amount"],
                    name: "a USD account and foreign entries without a positive booked amount retain the entered face",
                },
            ],
        },
        id: "import-plan-rows-land-once",
        law: {
            authority:
                "apps/native/src/domain/app-import/plan.test.ts 'books a foreign entry on a non-USD account at what the account was charged', 'drops rows on or after the overlap day and skips a budget the ledger already has' and 'uses noon when the write timestamp falls on another local day'; packages/importer/src/analysis.ts matchedEntryUids JSDoc 'each Outlayr entry vouches for one source entry'; packages/importer/src/plan.test.ts 'only skips a backup entry for one in the account it lands in'; apps/native/src/content/app-import.content.ts 'appImport.start.skipMatchesDetail' 'Same account, day, amount and currency count as a match'",
            limits: "Categories, notes, budgets, one-sided transfers, removed and existing accounts are outside the domain. A pair is judged as its two entries. Transfers do not take part in matching.",
            statement:
                "For every backup and every start choice, each source entry that the start choice keeps is written exactly once, as a plain entry or as one end of a pair transfer, with its booked amount, currency, direction, local day and landing account, and no entry the start choice drops is written.",
        },
        model: (resolved, trace) => {
            const read = readTrace(trace);
            return read == null ? [] : expectedRows(resolved, read.inputs, resolved.spec.start);
        },
        owns: ["src/plan.ts#buildImportPlan", "src/analysis.ts#matchedEntryUids"],
        resolve: (spec: Spec) => resolve(spec, true),
        work: { ratio: 1 },
    });

    oracleProperty({
        calibrations: [
            {
                corrupt: (trace) =>
                    trace.map((observation) => {
                        if (observation.checkpoint !== "written") {
                            return observation;
                        }
                        const written = observation.value as Written;
                        return { ...observation, value: { ...written, transfers: [] } };
                    }),
                history: { constructed: "a transfer between two accounts is written with both amounts" },
                law: "recorded transfers land once",
                name: "the recorded transfer lost",
            },
        ],
        check: (_, observations, expected: ReturnType<typeof expectedTransfers>) => {
            const trace = readTrace(observations);
            if (trace == null) {
                return violation("written", String(observations[0]?.value), "recorded transfers land once");
            }
            const want = sortedJson(expected);
            const got = sortedJson(trace.written.transfers.filter((transfer) => transfer.note === "T"));
            return differs("recorded transfers", "recorded transfers land once", got, want) ?? pass;
        },
        driver: drive,
        histories: { ...histories, arbitrary: specArbitrary("transfers") },
        id: "import-plan-recorded-transfers-land-once",
        law: {
            authority:
                "commit 733df978b 'read Rial transfers instead of dropping them'; apps/native/src/domain/app-import/plan.test.ts:58 (pairs, a one-sided transfer and a frozen rate)",
            limits: "A transfer whose two ends land on the same account is dropped by design of this check (see the report's design question). Transfers cut by a cutoff follow the cutoff day.",
            statement:
                "For every backup, each recorded transfer between two different landing accounts that the start choice keeps is written exactly once with both amounts, both currencies and its local day.",
        },
        model: (resolved, trace) => {
            const read = readTrace(trace);
            return read == null ? [] : expectedTransfers(resolved, read.inputs, resolved.spec.start);
        },
        owns: ["src/plan.ts#buildImportPlan"],
        resolve: (spec: Spec) => resolve(spec),
    });
});
