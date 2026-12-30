import { bankBalanceGap } from "@outlayr/money/bank-balance";
import { balancesAtCheck } from "@outlayr/money/ledger-view";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import { accountRow, ledgerBooks, rateRow, transactionRow, transferRow } from "../../../lib/test-ledger";
import {
    balanceRows,
    cardCreditUse,
    checkBalances,
    checkedAge,
    heldBalance,
    monthlyChanges,
    openCycle,
    periodChange,
} from "./model";

const at = (iso: string) => Date.parse(iso);
const meta = (currency: string) => [
    { key: "currency", value: currency },
    { key: "timeZone", value: "UTC" },
];

describe("open cycle", () => {
    it("holds the bar still on a month that ends early", () => {
        const cycle = openCycle(31, 25, "2026-02-15");
        expect(cycle).toStrictEqual({
            closedOn: "2026-01-31",
            closesOn: "2026-02-28",
            dueOn: "2026-03-25",
            progress: 15 / 28,
            closeAt: 28 / 53,
        });
    });

    it("moves the payment into the next month when the short month passes it", () => {
        const cycle = openCycle(31, 5, "2026-02-10");
        expect(cycle).toStrictEqual({
            closedOn: "2026-01-31",
            closesOn: "2026-02-28",
            dueOn: "2026-03-05",
            progress: 10 / 28,
            closeAt: 28 / 33,
        });
    });
});

describe("checked age", () => {
    const caracas = { offsetAt: () => -4 * 60 * 60 * 1000, today: "2026-11-08" };

    it("counts local days, not 24 hour spans", () => {
        expect(checkedAge(Date.parse("2026-11-08T03:00:00Z"), caracas)).toStrictEqual({
            state: "yesterday",
        });
        expect(checkedAge(Date.parse("2026-11-08T05:00:00Z"), caracas)).toStrictEqual({
            state: "today",
        });
    });
});

it("uses the preceding close for each monthly change, including a move out of debt", () => {
    const months = monthlyChanges([{ net: -125 }, { net: 75 }, { net: 40 }]);
    expect(months.map(({ change }) => change)).toStrictEqual([200, -35]);
});

describe("account money math", () => {
    it("finds no bank gap while a split charge and its loan are both pending", () => {
        const day = at("2026-10-02T10:00:00Z");
        const books = ledgerBooks({
            accounts: ["bank", "friend"].map((localId, sortOrder) =>
                accountRow({
                    currency: "USD",
                    initialBalance: localId === "bank" ? 1000 : 0,
                    initialBalanceDate: at("2026-10-01T00:00:00Z"),
                    localId,
                    name: localId,
                    sortOrder,
                })
            ),
            appMeta: meta("USD"),
            transactions: [
                transactionRow({ accountId: "bank", amount: 20, currency: "USD", date: day, day, localId: "dinner" }),
            ],
            transfers: [
                transferRow({
                    date: day,
                    day,
                    fromAccountId: "bank",
                    fromAmount: 40,
                    localId: "loan",
                    splitForId: "dinner",
                    toAccountId: "friend",
                    toAmount: 40,
                }),
            ],
        });
        const ledger = prepareLedger(books, at("2026-10-03T00:00:00Z"));
        const asOf = at("2026-10-02T12:00:00Z");
        expect(
            bankBalanceGap({
                bank: { asOf, currency: "USD", currentMinor: 100_000 },
                currency: "USD",
                filedSeq: null,
                linkedCount: 1,
                pendingIds: ["dinner"],
                rows: balanceRows(ledger, "bank"),
                syncedThrough: 0,
                total: heldBalance(ledger, "bank"),
                transactionsAsOf: asOf,
                transferLegs: [],
                transferLegsComplete: true,
            })
        ).toBeNull();
    });

    it("reads the balance at check from grouped foreign flows", () => {
        const books = ledgerBooks({
            accounts: [
                accountRow({
                    currency: "EUR",
                    initialBalance: 0,
                    initialBalanceDate: at("2026-10-01T00:00:00Z"),
                    localId: "eur",
                    name: "Euro",
                    sortOrder: 0,
                }),
            ],
            appMeta: meta("EUR"),
            exchangeRates: [rateRow({ date: "2026-10-01", quote: "EUR", rate: 0.4 })],
            transactions: [
                transactionRow({
                    accountId: "eur",
                    amount: 0.01,
                    amountUsd: null,
                    currency: "USD",
                    date: at("2026-10-02T10:00:00Z"),
                    day: at("2026-10-02T10:00:00Z"),
                    income: false,
                    localId: "first",
                }),
                transactionRow({
                    accountId: "eur",
                    amount: 0.01,
                    amountUsd: null,
                    currency: "USD",
                    date: at("2026-10-02T14:00:00Z"),
                    day: at("2026-10-02T14:00:00Z"),
                    income: false,
                    localId: "second",
                }),
            ],
        });
        const ledger = prepareLedger(books, at("2026-10-03T00:00:00Z"));
        const checked = checkBalances(ledger, {
            balance: -0.01,
            checkedAt: at("2026-10-02T12:00:00Z"),
            currency: "EUR",
            id: "eur",
            initialBalance: 0,
        });
        expect(checked).toStrictEqual({ ledgerAt: 0, since: -0.01 });
    });

    it("values a legacy USD row without amountUsd the way the live balance does", () => {
        const books = ledgerBooks({
            accounts: [
                accountRow({
                    currency: "EUR",
                    initialBalance: 0,
                    initialBalanceDate: at("2026-10-01T00:00:00Z"),
                    localId: "eur",
                    name: "Euro",
                    sortOrder: 0,
                }),
            ],
            appMeta: meta("EUR"),
            exchangeRates: [rateRow({ date: "2026-10-02", quote: "EUR", rate: 0.4 })],
            transactions: [
                transactionRow({
                    accountId: "eur",
                    amount: 100,
                    amountUsd: null,
                    currency: "USD",
                    date: at("2026-10-02T10:00:00Z"),
                    day: at("2026-10-02T10:00:00Z"),
                    income: false,
                    localId: "legacy",
                }),
            ],
        });
        const ledger = prepareLedger(books, at("2026-10-03T00:00:00Z"));
        const balance = heldBalance(ledger, "eur");
        expect(balance).toBe(-40);
        const checked = checkBalances(ledger, {
            balance,
            checkedAt: at("2026-10-02T12:00:00Z"),
            currency: "EUR",
            id: "eur",
            initialBalance: 0,
        });
        expect(checked).toStrictEqual({ ledgerAt: -40, since: 0 });
        // What the MCP server returns for the same check.
        const accounts = books.accounts.map((row) => ({ ...row, checkedAt: at("2026-10-02T12:00:00Z") }));
        expect(balancesAtCheck({ ...books, accounts }, ledger.rates, ledger.now).get("eur")).toBe(checked.ledgerAt);
        expect(periodChange(ledger, "eur", "2026-10-01")).toBe(-40);
    });

    it("counts transfers in the change over the month", () => {
        const books = ledgerBooks({
            accounts: [
                accountRow({
                    initialBalance: 0,
                    initialBalanceDate: at("2026-09-01T00:00:00Z"),
                    localId: "chase",
                    name: "Chase",
                    sortOrder: 0,
                }),
                accountRow({
                    initialBalance: 0,
                    initialBalanceDate: at("2026-09-01T00:00:00Z"),
                    localId: "cash",
                    name: "Cash",
                    sortOrder: 1,
                }),
            ],
            appMeta: meta("USD"),
            transfers: [
                transferRow({
                    date: at("2026-10-12T12:00:00Z"),
                    day: at("2026-10-12T12:00:00Z"),
                    fromAccountId: "chase",
                    fromAmount: 500,
                    fromAmountUsd: 500,
                    localId: "move",
                    toAccountId: "cash",
                    toAmount: 500,
                    toAmountUsd: 500,
                }),
            ],
        });
        const ledger = prepareLedger(books, at("2026-10-20T15:00:00Z"));
        expect(periodChange(ledger, "cash", "2026-10-01")).toBe(500);
        expect(periodChange(ledger, "chase", "2026-10-01")).toBe(-500);
    });

    it("counts debt above the limit as used and lets available go negative", () => {
        expect(cardCreditUse(-1200, 1000)).toStrictEqual({ available: -200, used: 1200 });
        expect(cardCreditUse(50, 1000)).toStrictEqual({ available: 1050, used: 0 });
    });
});
