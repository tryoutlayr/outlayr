import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import { accountRow, ledgerBooks, rateRow, transactionRow, transferRow } from "../../../lib/test-ledger";
import {
    cardCreditUse,
    cardStatement,
    checkBalances,
    checkedAge,
    heldBalance,
    monthlyChanges,
    openCycle,
    periodChange,
    statementCycle,
} from "./model";

const at = (iso: string) => Date.parse(iso);
const meta = (currency: string) => [
    { key: "currency", value: currency },
    { key: "timeZone", value: "UTC" },
];

describe("statement cycle", () => {
    it("closes this month once the statement day has passed", () => {
        expect(statementCycle(25, 20, "2026-11-08")).toStrictEqual({
            closedOn: "2026-10-25",
            dueOn: "2026-11-20",
            nextCloseOn: "2026-11-25",
        });
        expect(statementCycle(5, 25, "2026-11-08")).toStrictEqual({
            closedOn: "2026-11-05",
            dueOn: "2026-11-25",
            nextCloseOn: "2026-12-05",
        });
    });

    it("clamps day 31 to short months and crosses the year", () => {
        expect(statementCycle(31, 31, "2026-03-01")).toStrictEqual({
            closedOn: "2026-02-28",
            dueOn: "2026-03-31",
            nextCloseOn: "2026-03-31",
        });
        expect(statementCycle(10, 5, "2026-01-08")).toStrictEqual({
            closedOn: "2025-12-10",
            dueOn: "2026-01-05",
            nextCloseOn: "2026-01-10",
        });
    });
});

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

describe("card statement", () => {
    const card = {
        currency: "USD",
        openedDay: "2026-01-01",
        paymentDay: 20,
        statementDay: 25,
    };

    it("asks for the debt at the close less payments since", () => {
        const flows = [
            { day: "2026-10-03", value: -1440.3 },
            { day: "2026-10-26", value: 300 },
            { day: "2026-11-02", value: -82.45 },
        ];
        expect(cardStatement(card, { flows, start: -200 }, "2026-11-08", [])).toMatchObject({
            due: 1340.3,
            overdue: false,
            since: 82.45,
        });
    });

    it("never asks for less than zero and turns overdue after the due day", () => {
        expect(
            cardStatement(card, { flows: [{ day: "2026-10-28", value: 900 }], start: -200 }, "2026-11-08", [])?.due
        ).toBe(0);
        expect(cardStatement(card, { flows: [], start: -200 }, "2026-11-21", [])).toMatchObject({
            due: 200,
            overdue: true,
        });
    });

    it("leaves out installments billed after the due day, unless bought after the close", () => {
        const later = { day: "2026-12-14", remaining: 150, sequence: 2 };
        const billed = { day: "2026-11-14", remaining: 50, sequence: 1 };
        const rows = [billed, later];
        const flows = [{ day: "2026-10-03", value: -600 }];
        expect(
            cardStatement(card, { flows, start: -200 }, "2026-11-08", [{ purchaseDay: "2026-10-03", rows }])?.due
        ).toBe(650);
        expect(
            cardStatement(card, { flows, start: -200 }, "2026-11-08", [{ purchaseDay: "2026-10-30", rows }])?.due
        ).toBe(800);
        expect(cardStatement(card, { flows, start: -200 }, "2026-11-08", [{ purchaseDay: null, rows }])?.due).toBe(800);
    });

    it("shows no amount when the card is newer than the close", () => {
        expect(
            cardStatement({ ...card, openedDay: "2026-11-01" }, { flows: [], start: -200 }, "2026-11-08", [])?.due
        ).toBeNull();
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
