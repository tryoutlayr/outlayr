// buildImportPlan dates accounts from their full source history and links existing targets without moving balances.
// Plain entries can freeze a conversion. Transfers preserve the recorded note or name the missing end.
// These checks stop at the returned plan, before the writer runs.
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { describe, vi } from "vite-plus/test";

import { analyzeSnapshot } from "./analysis";
import { buildImportPlan } from "./plan";
import type {
    ImportChoices,
    ImportPlan,
    ImportSnapshot,
    OutlayrLedgerState,
    SourceAccount,
    SourceEntry,
    SourceTransfer,
} from "./types";

const decision = "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: ";
const now = Date.UTC(2026, 11, 15, 16, 43, 12, 345);
const day = "2024-03-01";
const createdAt = Date.parse(`${day}T12:00:00Z`);
const fresh = { kind: "new", accountKind: "asset" } as const;
const skip = { kind: "skip" } as const;
const merge = { kind: "merge", intoUid: "a" } as const;
const existing = { kind: "existing", accountId: "wallet" } as const;

function account(uid: string, overrides: Partial<SourceAccount> = {}): SourceAccount {
    return {
        uid,
        title: `  Cash ${uid}  `,
        currency: "VES",
        hidden: false,
        removed: false,
        mmColor: null,
        mmIcon: null,
        position: 0,
        storedBalance: 791,
        ...overrides,
    };
}

function entry(overrides: Partial<SourceEntry> = {}): SourceEntry {
    return {
        uid: "out",
        accountUid: "a",
        accountAmount: null,
        amount: 75,
        defaultAmount: 2,
        currency: "VES",
        categoryUid: null,
        income: false,
        note: "",
        day,
        createdAt,
        ...overrides,
    };
}

function transfer(overrides: Partial<SourceTransfer> = {}): SourceTransfer {
    return {
        uid: "transfer",
        fromAccountUid: "a",
        toAccountUid: "b",
        fromAmount: 75,
        toAmount: 2,
        fromCurrency: "VES",
        toCurrency: "USD",
        note: "  lunch  ",
        day,
        createdAt,
        ...overrides,
    };
}

interface History {
    label: string;
    snapshot: ImportSnapshot;
    choices: ImportChoices;
    ledger: Pick<OutlayrLedgerState, "accounts" | "entries"> & { offset: number };
}

function history(
    label: string,
    snapshot: Partial<ImportSnapshot>,
    choices: Partial<ImportChoices> = {},
    ledger: Partial<History["ledger"]> = {}
): History {
    return {
        label,
        snapshot: {
            accounts: [account("a"), account("b", { currency: "USD", position: 1 })],
            entries: [],
            transfers: [],
            categories: [],
            defaultCurrency: "USD",
            reminderCount: 0,
            removedEntryCount: 0,
            unreadRowCount: 0,
            version: 1,
            ...snapshot,
        },
        choices: {
            accounts: { a: fresh, b: fresh },
            categories: {},
            categoryMode: "keep",
            matchBalances: {},
            budgets: {},
            pairsAsTransfers: true,
            uncategorized: "leave",
            start: { kind: "all" },
            ...choices,
        },
        ledger: {
            accounts: [],
            entries: [],
            offset: 0,
            ...ledger,
        },
    };
}

function observePlan(project: (plan: ImportPlan) => unknown) {
    return ({ snapshot, choices, ledger: input }: History, observe: (checkpoint: string, value: unknown) => void) => {
        try {
            const ledger: OutlayrLedgerState = {
                accounts: input.accounts,
                entries: input.entries,
                categories: [],
                budgetCategoryIds: [],
                currency: "USD",
                currencyChosen: true,
                offsetAt: () => input.offset,
                presetLabel: (name) => name,
            };
            const analysis = analyzeSnapshot(snapshot, ledger);
            observe("plan", project(buildImportPlan(snapshot, analysis, choices, ledger)));
        } catch (error) {
            observe("error", String(error));
        }
    };
}

function checkPlan(law: string) {
    return (_: History, trace: readonly Observation[], expected: unknown) =>
        differs("plan", law, trace[0]?.value, expected) ?? pass;
}

const label = (h: History) => h.label;

const recorded = (["leave", "review", "other"] as const).flatMap((uncategorized) => {
    const oneEnd = [false, true].flatMap((income) => {
        const other = income ? "a" : "b";
        return [`  Savings ${other}  `, "   ", null].flatMap((title) =>
            [0, 1].map((scale) => {
                const accounts = [account("a"), account("b", { currency: "USD", position: 1 })]
                    .filter((a) => a.uid !== other || title !== null)
                    .map((a) => (a.uid === other ? { ...a, title: title ?? "" } : a));
                const movement = transfer(income ? { toAmount: 2 * scale } : { fromAmount: 75 * scale });
                const targets = Object.fromEntries(accounts.map(({ uid }) => [uid, uid === other ? skip : fresh]));
                const ordinary = entry({
                    accountUid: income ? "b" : "a",
                    currency: income ? "USD" : "VES",
                    amount: 1,
                    defaultAmount: null,
                });
                return history(
                    `${uncategorized} ${income ? "income" : "expense"} other=${title} scale=${scale}`,
                    { accounts, entries: uncategorized === "leave" ? [] : [ordinary], transfers: [movement] },
                    { accounts: targets, uncategorized }
                );
            })
        );
    });
    return [
        ...oneEnd,
        ...[
            transfer(),
            transfer({ fromAmount: 0 }),
            transfer({ toAmount: 0 }),
            transfer({ fromAccountUid: null }),
            transfer({ toAccountUid: null }),
        ].map((movement, i) => history(`${uncategorized} recorded ${i}`, { transfers: [movement] }, { uncategorized })),
    ];
});

const ledgerAccount = { id: "wallet", name: "Ledger", kind: "liability", currency: "VES" } as const;

const linkedTransfers = ["wallet", "savings"].flatMap((accountId) => {
    const accounts = [account("a"), account("b", { position: 1 })];
    const choices = { accounts: { a: existing, b: { ...existing, accountId } } };
    const ledger = { accounts: [ledgerAccount, { ...ledgerAccount, id: "savings", name: "Savings" }] };
    return [
        history(
            `recorded wallet to ${accountId}`,
            { accounts, transfers: [transfer({ toCurrency: "VES", toAmount: 75 })] },
            choices,
            ledger
        ),
        history(
            `pair wallet to ${accountId}`,
            { accounts, entries: [entry(), entry({ uid: "in", accountUid: "b", income: true })] },
            choices,
            ledger
        ),
    ];
});

const pairedWithVoucher = [ledgerAccount.id, null].map((accountId) =>
    history(
        `pair with voucher for ${accountId ?? "unassigned"}`,
        {
            entries: [entry(), entry({ uid: "in", accountUid: "b", income: true, amount: 2, currency: "USD" })],
        },
        { accounts: { a: existing, b: fresh }, start: { kind: "skipMatches" } },
        {
            accounts: [ledgerAccount],
            entries: [{ accountId, amount: 75, currency: "VES", date: createdAt, income: false }],
        }
    )
);

const pairs = [
    { a: fresh, b: fresh },
    { a: skip, b: fresh },
    { a: fresh, b: skip },
    { a: fresh, b: merge },
].flatMap((accounts) =>
    [true, false].flatMap((pairsAsTransfers) =>
        [
            [75, 2],
            [0, 2],
            [75, 0],
        ].map(([outgoing, incoming]) =>
            history(
                `pair ${accounts.a.kind} ${accounts.b.kind} ${pairsAsTransfers} ${outgoing}/${incoming}`,
                {
                    accounts: [
                        account("a"),
                        account("b", { position: 1, currency: accounts.b.kind === "merge" ? "VES" : "USD" }),
                    ],
                    entries: [
                        entry({ amount: outgoing }),
                        entry({
                            uid: "in",
                            accountUid: "b",
                            income: true,
                            amount: incoming,
                            currency: accounts.b.kind === "merge" ? "VES" : "USD",
                        }),
                    ],
                },
                { accounts, pairsAsTransfers }
            )
        )
    )
);

function transferRows({ entries, transfers, categories }: ImportPlan) {
    return {
        entries: entries
            .map(({ date, categoryKey, ...row }) => ({
                ...row,
                category: categoryKey === null ? null : categories.find((c) => c.key === categoryKey)?.name,
                day: date.toISOString().slice(0, 10),
            }))
            .sort((a, b) => Number(a.income) - Number(b.income) || a.amount - b.amount),
        transfers: transfers.map(({ date, ...row }) => ({ ...row, day: date.toISOString().slice(0, 10) })),
    };
}

function landingKey(sourceUid: string | null, choices: ImportChoices): string | null {
    let uid = sourceUid;
    while (uid != null) {
        const target = choices.accounts[uid];
        if (target?.kind !== "merge") {
            return target && target.kind !== "skip" ? uid : null;
        }
        uid = target.intoUid;
    }
    return null;
}

function transferModel({ snapshot, choices, ledger }: History) {
    const destination = (key: string) => {
        const target = choices.accounts[key];
        return target?.kind === "existing" ? `existing:${target.accountId}` : `new:${key}`;
    };
    const [record] = snapshot.transfers;
    const kept = snapshot.entries.filter((e) => {
        const target = e.accountUid == null ? undefined : choices.accounts[e.accountUid];
        return (
            choices.start.kind !== "skipMatches" ||
            target?.kind !== "existing" ||
            !ledger.entries.some(
                (v) =>
                    v.accountId === target.accountId &&
                    v.income === e.income &&
                    v.amount === e.amount &&
                    v.currency === e.currency
            )
        );
    });
    const entries = kept.map(({ accountUid, amount, currency, income, day: localDay, defaultAmount }) => ({
        accountKey: landingKey(accountUid, choices),
        amount,
        currency,
        income,
        category: choices.uncategorized === "other" ? "Other" : null,
        exchangeRate: currency === "VES" && amount > 0 && defaultAmount ? amount / defaultAmount : null,
        note: "",
        unreviewed: choices.uncategorized === "review",
        day: localDay,
    }));
    const [outgoing, incoming] = kept;
    const movement =
        record ??
        (outgoing && incoming && choices.pairsAsTransfers
            ? transfer({
                  fromAccountUid: outgoing.accountUid,
                  toAccountUid: incoming.accountUid,
                  fromAmount: outgoing.amount,
                  toAmount: incoming.amount,
                  fromCurrency: outgoing.currency,
                  toCurrency: incoming.currency,
                  day: outgoing.day,
                  note: "",
              })
            : null);
    if (movement) {
        const { fromAccountUid, toAccountUid, fromAmount, toAmount, fromCurrency, toCurrency, note } = movement;
        const fromAccountKey = landingKey(fromAccountUid, choices);
        const toAccountKey = landingKey(toAccountUid, choices);
        if (
            fromAccountKey &&
            toAccountKey &&
            destination(fromAccountKey) !== destination(toAccountKey) &&
            Math.min(fromAmount, toAmount) > 0
        ) {
            return {
                entries: [],
                transfers: [
                    {
                        fromAccountKey,
                        toAccountKey,
                        fromAmount,
                        toAmount,
                        fromCurrency,
                        toCurrency,
                        note,
                        day: movement.day,
                    },
                ],
            };
        }
        if (record && Boolean(fromAccountKey) !== Boolean(toAccountKey)) {
            const income = !fromAccountKey;
            const amount = income ? toAmount : fromAmount;
            const other = snapshot.accounts.find((a) => a.uid === (income ? fromAccountUid : toAccountUid));
            const entryRow = {
                accountKey: fromAccountKey ?? toAccountKey,
                amount,
                currency: income ? toCurrency : fromCurrency,
                income,
                category: null,
                exchangeRate: null,
                note: ["Transfer", other?.title.trim()].filter(Boolean).join(" "),
                unreviewed: false,
                day: record.day,
            };
            return { entries: amount > 0 ? [...entries, entryRow] : entries, transfers: [] };
        }
    }
    return { entries, transfers: [] };
}

const openingHistories = [-4, 5.5].flatMap((hours) => {
    const offset = hours * 3_600_000;
    const accounts = [account("a"), account("b", { position: 1 }), account("c", { position: 2 })];
    const ledger = {
        offset,
        accounts: [ledgerAccount],
        entries: [{ accountId: "wallet", amount: 75, currency: "VES", date: createdAt, income: false }],
    };
    const choices = { accounts: { a: existing, b: merge, c: fresh } };
    const movement = transfer({ toCurrency: "VES", toAmount: 75 });
    return [
        history(`${hours} empty`, { accounts }, choices, ledger),
        history(
            `${hours} two-hop merge`,
            {
                accounts,
                entries: [entry({ day: "2024-02-25" }), entry({ uid: "later", accountUid: "b" })],
            },
            { accounts: { a: { kind: "merge", intoUid: "b" }, b: { kind: "merge", intoUid: "c" }, c: fresh } },
            ledger
        ),
        history(
            `${hours} opening`,
            {
                accounts: [
                    account("a"),
                    account("b", { openingBalance: 50, openingDay: "2024-02-29", position: 1 }),
                    account("c", { openingDay: "2024-03-15", openingBalance: 25, position: 2 }),
                ],
                entries: [entry(), entry({ uid: "earlier", accountUid: "c", day: "2024-02-25" })],
            },
            choices,
            ledger
        ),
        history(
            `${hours} matched`,
            { accounts, entries: [entry({ accountUid: "b" }), entry({ uid: "later", day: "2024-03-15" })] },
            { ...choices, start: { kind: "skipMatches" } },
            ledger
        ),
        history(
            `${hours} cutoff`,
            { accounts, transfers: [{ ...movement, fromAccountUid: "c" }] },
            { ...choices, start: { kind: "cutoff" } },
            ledger
        ),
        history(`${hours} merged transfer`, { accounts, transfers: [movement] }, choices, ledger),
        history(
            `${hours} skipped category`,
            {
                accounts,
                entries: [
                    entry({ categoryUid: "food", accountUid: "b" }),
                    entry({ uid: "orphan", accountUid: null, day: "2024-02-18" }),
                ],
                categories: [
                    {
                        uid: "food",
                        title: "Meals",
                        income: false,
                        limit: null,
                        mmColor: null,
                        mmIcon: null,
                        parentUid: null,
                        removed: false,
                        position: 0,
                    },
                ],
            },
            { ...choices, categories: { food: skip } },
            ledger
        ),
    ];
});

function openingDates({ snapshot, choices, ledger }: History) {
    const events = [
        ...snapshot.accounts.map((a) => ({ uid: a.uid, date: a.openingDay })),
        ...snapshot.entries.map((e) => ({ uid: e.accountUid, date: e.day })),
        ...snapshot.transfers.flatMap((t) => [t.fromAccountUid, t.toAccountUid].map((uid) => ({ uid, date: t.day }))),
    ];
    return snapshot.accounts.flatMap(({ uid: key }) => {
        const choice = choices.accounts[key];
        if (choice?.kind !== "existing" && choice?.kind !== "new") {
            return [];
        }
        const starts = events.flatMap(({ uid, date }) =>
            date && landingKey(uid, choices) === key ? [Date.parse(date) - ledger.offset] : []
        );
        return [{ key, time: starts.length ? Math.min(...starts) : now }];
    });
}

function openingDriver({ accounts }: ImportPlan) {
    return accounts
        .map(({ key, initialBalanceDate }) => ({ key, time: initialBalanceDate.getTime() }))
        .sort((a, b) => a.key.localeCompare(b.key));
}

const accountHistories = [
    account("a", { title: "  Credit line ", mmIcon: " credit_card ", mmColor: "#339476" }),
    account("a", { title: "  Cash  " }),
    account("a", { title: "  Debit ", mmIcon: "credit_card", storedBalance: -91, mmColor: "#7D76BA" }),
].flatMap((source) =>
    [
        fresh,
        { kind: "new", accountKind: "liability" } as const,
        existing,
        { kind: "existing", accountId: "missing" } as const,
    ].map((target) =>
        history(
            `${source.title.trim()} ${target.kind} ${target.kind === "new" ? target.accountKind : target.accountId}`,
            { accounts: [source], entries: [entry()] },
            { accounts: { a: target } },
            { accounts: [{ ...ledgerAccount, id: "unrelated", kind: "asset" }, ledgerAccount] }
        )
    )
);

function accountMetadata({ snapshot, choices, ledger }: History) {
    return snapshot.accounts.map((source) => {
        const target = choices.accounts[source.uid];
        const card = source.mmIcon?.trim() === "credit_card";
        const suggested =
            source.title.includes("Credit") || (card && (source.storedBalance ?? 0) < 0) ? "liability" : "asset";
        const existingId = target?.kind === "existing" ? target.accountId : null;
        const kind =
            target?.kind === "new"
                ? target.accountKind
                : (ledger.accounts.find((a) => a.id === existingId)?.kind ?? suggested);
        return {
            key: source.uid,
            existingId,
            kind,
            name: source.title.trim(),
            color: source.mmColor === "#339476" ? "#339475" : (source.mmColor ?? "#B56858"),
            icon: card ? "CreditCard" : "MoreHorizontalCircle01",
            ...(existingId && { initialBalance: 0, expectedBalance: null }),
        };
    });
}

function metadata({ accounts }: ImportPlan) {
    return accounts.map(({ key, existingId, kind, name, color, icon, initialBalance, expectedBalance }) => ({
        key,
        existingId,
        kind,
        name,
        color,
        icon,
        ...(existingId && { initialBalance, expectedBalance }),
    }));
}

const dollars = new Set(["USD", "USDC", "USDT"]);
const rates = [...dollars, "EUR"].flatMap((defaultCurrency) =>
    [...dollars, "VES", "EUR"].map((currency) =>
        history(
            `${currency} with default ${defaultCurrency}`,
            {
                defaultCurrency,
                accounts: [account("a", { currency }), account("b", { currency: "USD", position: 1 })],
                transfers: [
                    transfer({ fromCurrency: currency }),
                    transfer({ uid: "one", fromCurrency: currency, toAccountUid: null, day: "2024-03-02" }),
                ],
                entries: [
                    ...[2, null, 0, -1, 7].map((defaultAmount, i) =>
                        entry({
                            uid: String(i),
                            currency,
                            amount: i === 4 ? 0 : 75,
                            defaultAmount,
                            createdAt: createdAt + i,
                        })
                    ),
                    entry({
                        uid: "foreign",
                        currency: "USD",
                        amount: 3,
                        accountAmount: 125.5,
                        defaultAmount: 4,
                        createdAt: createdAt + 10,
                    }),
                    entry({ uid: "negative", currency, amount: -75, createdAt: createdAt + 11 }),
                    entry({
                        uid: "non-dollar",
                        currency: "VES",
                        amount: 45,
                        accountAmount: 9,
                        defaultAmount: 5,
                        createdAt: createdAt + 12,
                    }),
                ],
            },
            { pairsAsTransfers: false }
        )
    )
);

function frozenRates({ snapshot }: History) {
    const [owner] = snapshot.accounts;
    const plain = snapshot.entries.map((e) => {
        const converted =
            owner &&
            !dollars.has(owner.currency) &&
            e.currency !== owner.currency &&
            e.accountAmount != null &&
            e.accountAmount > 0;
        const amount = converted ? e.accountAmount : e.amount;
        const currency = converted ? owner.currency : e.currency;
        if (
            !dollars.has(snapshot.defaultCurrency) ||
            dollars.has(currency) ||
            amount == null ||
            e.defaultAmount == null ||
            Math.min(amount, e.defaultAmount) <= 0
        ) {
            return null;
        }
        return amount / e.defaultAmount;
    });
    const oneSided = snapshot.transfers.filter((t) => !t.toAccountUid);
    return { entries: [...plain, ...oneSided.map(() => null)], transferRates: [] };
}

function plannedRates({ entries, transfers }: ImportPlan) {
    return {
        entries: entries.toSorted((a, b) => a.date.getTime() - b.date.getTime()).map((e) => e.exchangeRate),
        transferRates: transfers.flatMap((t) =>
            "exchangeRate" in t && t.exchangeRate != null ? [t.exchangeRate] : []
        ),
    };
}

describe("import plan details", () => {
    oracleProperty({
        id: "import-plan-opening-date",
        law: {
            authority: `${decision}Use the earliest ledger day touching the account or any merged member, including stated opening days and unwritten movements, or the plan instant when none exists.`,
            statement:
                "Every planned account opens at the ledger start of the earliest member opening, source entry or transfer day, even after cutoff, skipMatches or a category skip, or at build time with no such day.",
            limits: "Up to two merge levels, fixed UTC offsets of -4 and +5:30, a frozen clock and valid calendar days.",
        },
        owns: ["src/plan.ts#planAccounts", "src/plan.ts#landingTargets", "src/analysis.ts#matchedEntryUids"],
        work: { ratio: 1 },
        histories: {
            enumerated: openingHistories,
            states: [
                "all",
                "now",
                "opening",
                "cutoff",
                "skipMatches",
                "merged transfer",
                "two-hop merge",
                "skipped category",
                "east",
                "west",
            ],
        },
        label,
        reached: ({ snapshot, choices, ledger }, _, expected: ReturnType<typeof openingDates>) => [
            ledger.offset > 0 ? "east" : "west",
            choices.start.kind,
            ...(expected.some((a) => a.time === now) ? ["now"] : []),
            ...(snapshot.accounts.some((a) => a.openingDay) ? ["opening"] : []),
            ...(Object.values(choices.accounts).some(
                (target) => target.kind === "merge" && choices.accounts[target.intoUid]?.kind === "merge"
            )
                ? ["two-hop merge"]
                : []),
            ...(snapshot.transfers.some((t) => t.fromAccountUid === "a" && t.toAccountUid === "b")
                ? ["merged transfer"]
                : []),
            ...(choices.categories.food?.kind === "skip" ? ["skipped category"] : []),
        ],
        model: openingDates,
        driver: (h, observe) => {
            vi.setSystemTime(now);
            try {
                observePlan(openingDriver)(h, observe);
            } finally {
                vi.useRealTimers();
            }
        },
        check: checkPlan("opening date"),
        calibrations: [
            {
                history: { enumerated: "-4 cutoff" },
                law: "opening date",
                name: "ignore unwritten transfers",
                driver: observePlan((plan) => openingDriver(plan).map((row) => ({ ...row, time: now }))),
            },
        ],
    });

    oracleProperty({
        id: "import-plan-target",
        law: {
            authority: `${decision}Existing choices link the chosen id with zero opening and no expected balance, using the ledger kind or source suggestion if missing, while new choices use their chosen kind and both map the trimmed title, palette color and icon.`,
            statement:
                "Each existing target keeps its id and ledger kind or suggested fallback, opens at zero and has null expected balance, while a new target uses its chosen kind and both take the trimmed source name, nearest palette color and Outlayr icon.",
            limits: "One source, exact, neighboring and absent palette colors, credit card or absent icon and asset or liability choices. No writer behavior.",
        },
        owns: ["src/plan.ts#planAccounts"],
        label,
        histories: { enumerated: accountHistories, states: ["new", "existing", "missing", "styled", "default"] },
        reached: ({ snapshot, choices, ledger }) => {
            const target = choices.accounts.a;
            return [
                target?.kind === "existing" && !ledger.accounts.some((a) => a.id === target.accountId)
                    ? "missing"
                    : (target?.kind ?? ""),
                snapshot.accounts[0]?.mmIcon ? "styled" : "default",
            ];
        },
        model: accountMetadata,
        driver: observePlan(metadata),
        check: checkPlan("account target"),
        calibrations: [
            {
                history: { enumerated: "Cash existing wallet" },
                law: "account target",
                name: "open an existing account with the source balance",
                driver: observePlan((plan) => metadata(plan).map((row) => ({ ...row, initialBalance: 791 }))),
            },
        ],
    });

    oracleProperty({
        id: "import-plan-frozen-rate",
        law: {
            authority: `${decision}Only a positive non-USD-valued booking with a positive USD-valued default amount freezes their quotient and transfers never carry a rate.`,
            statement:
                "Every plain entry freezes the booked amount divided by defaultAmount exactly when both are positive, the booking is not USD-valued and the default is USD-valued, otherwise the rate is null, including on one-sided transfer entries, and no transfer carries a rate.",
            limits: "USD, USDT, USDC, VES and EUR with positive, absent, zero and negative amounts. Each history includes a recorded transfer and a one-sided expense. The transfer notes law also covers pairs.",
        },
        owns: ["src/plan.ts#planPlainEntries", "src/plan.ts#planRecordedTransfers"],
        label,
        histories: {
            enumerated: rates,
            states: [
                "foreign",
                "USD",
                "USDC",
                "USDT",
                "non-dollar default",
                "zero",
                "missing",
                "negative",
                "frozen",
                "one-sided",
                "recorded",
            ],
        },
        reached: ({ snapshot }, _, expected: ReturnType<typeof frozenRates>) => [
            dollars.has(snapshot.defaultCurrency) ? snapshot.defaultCurrency : "non-dollar default",
            ...(snapshot.entries.some((e) => e.accountAmount && e.currency !== snapshot.accounts[0]?.currency)
                ? ["foreign"]
                : []),
            ...(snapshot.entries.some((e) => e.amount === 0 || e.defaultAmount === 0) ? ["zero"] : []),
            ...(snapshot.entries.some((e) => e.defaultAmount === null) ? ["missing"] : []),
            ...(snapshot.entries.some((e) => e.amount < 0) ? ["negative"] : []),
            ...(expected.entries.some((rate) => rate != null) ? ["frozen"] : []),
            ...(snapshot.transfers.some((t) => t.toAccountUid == null) ? ["one-sided"] : []),
            ...(snapshot.transfers.some((t) => t.toAccountUid != null) ? ["recorded"] : []),
        ],
        model: frozenRates,
        driver: observePlan(plannedRates),
        check: checkPlan("frozen rate"),
        calibrations: [
            {
                history: { enumerated: "VES with default USDT" },
                law: "frozen rate",
                name: "ignore a pegged default",
                driver: observePlan((plan) => ({ ...plannedRates(plan), entries: plan.entries.map(() => null) })),
            },
        ],
    });

    oracleProperty({
        id: "import-plan-transfer-notes",
        law: {
            authority: `${decision}Recorded transfers preserve notes verbatim, pairs have empty notes and one-sided transfers become reviewed, uncategorized entries without rates naming the other source account, whatever the uncategorized choice (confirmed as a bug fix the same day).`,
            statement:
                "For every positive transfer between distinct targets keep the original note or an empty note for a pair. Drop same-account recorded transfers and keep same-account pairs as plain entries. For one landing end write its expense or income with no category or rate, unreviewed false and Transfer followed by the other trimmed title if present. Only the ordinary expense follows the review or Other choice.",
            limits: "One recorded transfer or one unambiguous pair per backup, including skipped and missing ends, shared or distinct existing targets and zero amounts at the positive boundary. The pair can have one matching or unassigned ledger voucher on the same day.",
        },
        owns: ["src/plan.ts#buildImportPlan", "src/analysis.ts#matchedEntryUids"],
        histories: {
            enumerated: [...recorded, ...pairs, ...pairedWithVoucher, ...linkedTransfers],
            states: [
                "leave",
                "review",
                "other",
                "income",
                "expense",
                "blank",
                "absent",
                "pair",
                "merged",
                "same existing pair",
                "same existing recorded",
                "mixed review",
                "mixed other",
                "skipped",
                "zero",
                "recorded",
                "matched end",
                "unclaimed voucher",
            ],
        },
        label,
        reached: ({ choices, snapshot }, _, expected: ReturnType<typeof transferModel>) => {
            const states: string[] = [choices.uncategorized];
            if (choices.start.kind === "skipMatches") {
                states.push(expected.transfers.length ? "unclaimed voucher" : "matched end");
            }
            const [record] = snapshot.transfers;
            const { a: from, b: to } = choices.accounts;
            if (from?.kind === "existing" && to?.kind === "existing" && from.accountId === to.accountId) {
                states.push(record ? "same existing recorded" : "same existing pair");
            }
            if (expected.transfers.length) {
                states.push(record ? "recorded" : "pair");
            }
            const transferEntry = expected.entries.find((row) => row.note);
            if (record && transferEntry) {
                states.push(transferEntry.income ? "income" : "expense");
                if (snapshot.entries.length) {
                    states.push(`mixed ${choices.uncategorized}`);
                }
            }
            if (snapshot.accounts.some((a) => !a.title.trim())) {
                states.push("blank");
            }
            if (snapshot.accounts.length === 1) {
                states.push("absent");
            }
            if (snapshot.entries.some((e) => e.amount === 0)) {
                states.push("zero");
            }
            if (choices.accounts.b?.kind === "merge") {
                states.push("merged");
            }
            if (!record && Object.values(choices.accounts).some((a) => a.kind === "skip")) {
                states.push("skipped");
            }
            return states;
        },
        model: transferModel,
        driver: observePlan(transferRows),
        check: checkPlan("transfer notes"),
        calibrations: [
            {
                history: { enumerated: "leave recorded 0" },
                name: "trim a recorded note",
                law: "transfer notes",
                driver: observePlan((plan) =>
                    transferRows({ ...plan, transfers: plan.transfers.map((t) => ({ ...t, note: t.note.trim() })) })
                ),
            },
        ],
    });
});
