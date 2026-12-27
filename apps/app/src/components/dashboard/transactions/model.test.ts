import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import type { LedgerRow } from "../../../lib/dashboard-series-ledger";
import { accountRow, categoryRow, envelope, ledgerBooks, transactionRow, transferRow } from "../../../lib/test-ledger";
import type { FoldedRow } from "../home/rows";
import { reviewIdsOf } from "../shell/review-count";
import {
    csvOf,
    dayRunsOf,
    exportLines,
    inTab,
    narrowed,
    queryRows,
    rangeOf,
    rowSearch,
    tally,
    transferMoves,
    weekSpending,
} from "./model";
import type { LedgerQuery } from "./model";

const NOW = Date.parse("2026-11-08T15:00:00Z");

const category = (localId: string, income = false) =>
    categoryRow({
        ...envelope(localId, 1),
        color: "#000000",
        income,
        name: localId,
    });

const account = (localId: string, currency: string) =>
    accountRow({
        ...envelope(localId, 1),
        currency,
        initialBalanceUsd: 0,
        name: localId,
    });

const entry = (localId: string, iso: string, amount: number, extra: Partial<Doc<"transactions">> = {}) =>
    transactionRow({
        ...envelope(localId, 1),
        accountId: "chase",
        amount,
        amountUsd: amount,
        categoryId: "food",
        date: Date.parse(iso),
        note: localId,
        ...extra,
    });

const ledger = prepareLedger(
    ledgerBooks({
        accounts: [account("chase", "USD"), account("savings", "USD")],
        appMeta: [{ key: "timeZone", value: "America/Caracas" }],
        categories: [category("food"), category("salary", true)],
        transactions: [
            // 22:30 on Nov 7 in Caracas (UTC-4), already Nov 8 in UTC.
            entry("late dinner", "2026-11-08T02:30:00Z", 40),
            entry("breakfast", "2026-11-08T12:00:00Z", 12),
            entry("pay", "2026-11-07T14:00:00Z", 1000, { categoryId: "salary", income: true }),
            entry("amazon", "2026-11-06T14:00:00Z", 100, { accountId: "chase" }),
            entry("foreign fee", "2026-11-06T14:00:00Z", 3, { categoryId: null, feeForId: "amazon" }),
            entry("wire fee", "2026-11-05T14:00:00Z", 25, { categoryId: null, transferId: "move" }),
            entry("october", "2026-10-31T14:00:00Z", 8),
        ],
        transfers: [
            transferRow({
                ...envelope("move", 1),
                date: Date.parse("2026-11-05T14:00:00Z"),
                fromAccountId: "chase",
                fromAmount: 500,
                fromAmountUsd: 500,
                toAccountId: "savings",
                toAmount: 500,
                toAmountUsd: 500,
            }),
        ],
    }),
    NOW
);

const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };

const query = (patch: Partial<LedgerQuery> = {}): LedgerQuery => ({
    accounts: [],
    categories: [],
    max: null,
    min: null,
    q: "",
    range: NOVEMBER,
    sort: "newest",
    type: undefined,
    ...patch,
});

const textOf = (row: FoldedRow) => ("fromId" in row ? `${row.fromId} ${row.toId}` : row.note);
const ids = (patch: Partial<LedgerQuery>) => queryRows(ledger, query(patch), textOf).map((row) => row.id);

it("matches merchant choices together without picking up an unnamed expense with that category", () => {
    const rows = queryRows(ledger, query({ range: null }), textOf);
    const breakfast = rows.find((row) => row.id === "breakfast");
    if (!breakfast || !("income" in breakfast)) {
        throw new Error("missing breakfast");
    }
    const matches = narrowed(
        [...rows, { ...breakfast, id: "no-name", note: "" }, { ...breakfast, id: "named", note: "  Food  " }],
        { merchants: ["food", "AMAZON"], tagged: null }
    );
    expect(matches.map((row) => row.id)).toStrictEqual(["amazon", "named"]);
});

it("keeps the all-dates review count reachable when a future entry and attached fees carry flags", () => {
    const flagged = prepareLedger(
        {
            ...ledger.books,
            transactions: ledger.books.transactions.map((row) => ({
                ...row,
                date: row.localId === "pay" ? NOW + 1 : row.date,
                deletedAt: row.localId === "breakfast" ? NOW : null,
                unreviewed: true,
            })),
        },
        NOW
    );
    const flaggedIds = reviewIdsOf(flagged);
    const posted = queryRows(flagged, query({ range: null }), () => "");
    expect(flaggedIds).toStrictEqual(new Set(["late dinner", "amazon", "october"]));
    expect(posted.filter((row) => inTab("review", row, flaggedIds))).toHaveLength(flaggedIds.size);
});

describe("dayRunsOf", () => {
    const rows = queryRows(ledger, query(), textOf);
    const rowNamed = (id: string) => {
        const found = rows.find((row) => row.id === id);
        if (!found) {
            throw new Error(`missing row ${id}`);
        }
        return found;
    };

    it("splits a day into adjacent runs and counts only the rows under each header", () => {
        const runs = dayRunsOf(ledger, [rowNamed("late dinner"), rowNamed("breakfast"), rowNamed("pay")]);
        expect(runs.map((run) => [run.day, run.count, run.net])).toStrictEqual([
            ["2026-11-07", 1, -40],
            ["2026-11-08", 1, -12],
            ["2026-11-07", 1, 1000],
        ]);
    });

    it("nets income and spending and a transfer's fee, never the money a transfer moves", () => {
        const day = "2026-11-06";
        const group = [rowNamed("pay"), rowNamed("amazon"), rowNamed("move")].map((row) => ({ ...row, day }));
        const footer = tally(ledger, group);
        const [run] = dayRunsOf(ledger, group);

        expect(run).toMatchObject({ count: 3, day });
        expect(run?.net).toBe(footer.in - footer.out);
        expect(run?.net).toBe(872);
    });

    it("values a foreign-currency row in the ledger currency, as the footer does", () => {
        const foreign = prepareLedger(
            ledgerBooks({
                accounts: [account("chase", "USD")],
                appMeta: [{ key: "timeZone", value: "America/Caracas" }],
                categories: [category("food")],
                transactions: [entry("euro lunch", "2026-11-02T14:00:00Z", 50, { amountUsd: 54, currency: "EUR" })],
            }),
            NOW
        );
        const listed = queryRows(foreign, query(), textOf);
        const [run] = dayRunsOf(foreign, listed);

        expect(tally(foreign, listed)).toMatchObject({ count: 1, in: 0, out: 54 });
        expect(run?.net).toBe(-54);
    });
});

describe("tally", () => {
    it("counts a transfer's fee once and never the money moved between own accounts", () => {
        const rows = queryRows(ledger, query(), textOf);
        expect(rows.map((row) => row.id)).not.toContain("wire fee");
        expect(tally(ledger, rows)).toStrictEqual({ count: 5, in: 1000, out: 180 });
    });

    it("keeps the totals when fees stand alone in the expenses view", () => {
        const rows = queryRows(ledger, query({ type: "expenses" }), textOf);
        expect(rows.map((row) => row.id)).toStrictEqual(["breakfast", "late dinner", "amazon", "wire fee"]);
        expect(tally(ledger, rows)).toStrictEqual({ count: 4, in: 0, out: 180 });
    });
});

describe("queryRows", () => {
    it("keeps matches on the right entry when changing sort or import batch mid-search", () => {
        const search = rowSearch(ledger, textOf);
        const importedIds = new Set(["breakfast", "amazon"]);
        const matches = (patch: Partial<LedgerQuery>) => search(query({ importedIds, ...patch })).map((row) => row.id);

        expect(matches({ q: "a" })).toStrictEqual(["breakfast", "amazon"]);
        expect(matches({ q: "a", sort: "oldest" })).toStrictEqual(["amazon", "breakfast"]);
        expect(matches({ q: "am", sort: "oldest" })).toStrictEqual(["amazon"]);
        expect(matches({ q: "am", sort: "oldest", importedIds: new Set(["breakfast"]) })).toStrictEqual([]);
    });

    it("keeps fees with imported purchases and transfers without exporting unrelated activity on those accounts", () => {
        const importedIds = new Set(["amazon", "move"]);
        const rows = queryRows(ledger, query({ importedIds }), textOf);
        expect(rows.map((row) => row.id)).toStrictEqual(["amazon", "move"]);
        expect(tally(ledger, rows)).toStrictEqual({ count: 2, in: 0, out: 128 });
        expect(ids({ importedIds: new Set() })).toStrictEqual([]);
    });

    it("lists transfers with their fees folded in", () => {
        const [move] = queryRows(ledger, query({ type: "transfers" }), textOf);
        expect(move?.id).toBe("move");
        expect(move?.fees.map((fee) => fee.id)).toStrictEqual(["wire fee"]);
    });

    it("finds by words and by the exact amount, fees included", () => {
        expect(ids({ q: "DINNER" })).toStrictEqual(["late dinner"]);
        expect(ids({ q: "103" })).toStrictEqual(["amazon"]);
        expect(ids({ q: "100" })).toStrictEqual(["amazon"]);
        expect(ids({ q: "12,00" })).toStrictEqual(["breakfast"]);
    });

    it("bounds the amount on what the row costs with its fee", () => {
        expect(ids({ max: 102, min: 40 })).toStrictEqual(["late dinner"]);
        expect(ids({ min: 103 })).toStrictEqual(["pay", "amazon", "move"]);
    });

    it("keeps a fee on its entry when a filter would drop the fee itself", () => {
        const [amazon] = queryRows(ledger, query({ categories: ["food"], q: "amazon" }), textOf);
        expect(amazon?.fees.map((fee) => fee.id)).toStrictEqual(["foreign fee"]);
    });
});

describe("prepareLedger", () => {
    const books = (transactions: readonly Doc<"transactions">[]) =>
        ledgerBooks({
            accounts: [account("chase", "USD")],
            appMeta: [{ key: "timeZone", value: "America/Caracas" }],
            categories: [category("food")],
            transactions,
        });

    it("keeps future entries in upcoming, soonest first, and out of the rows the totals read", () => {
        const next = prepareLedger(
            books([
                entry("past", "2026-11-01T14:00:00Z", 20),
                entry("next year", "2027-03-02T14:00:00Z", 90),
                entry("soon", "2026-12-01T14:00:00Z", 10),
                entry("deleted", "2027-01-10T14:00:00Z", 5, { deletedAt: 1 }),
                entry("transfer leg", "2027-01-10T14:00:00Z", 5, { transferId: "move" }),
            ]),
            NOW
        );

        expect(next.rows.map((row) => row.id)).toStrictEqual(["past"]);
        expect(next.upcoming.map((row) => row.id)).toStrictEqual(["soon", "next year"]);
    });
});

describe("rangeOf", () => {
    it("widens the picked month to its quarter or year, honouring the first day of the month", () => {
        expect(rangeOf({ custom: {}, key: "2026-11", span: "quarter" }, 1)).toStrictEqual({
            from: "2026-10-01",
            to: "2026-12-31",
        });
        expect(rangeOf({ custom: {}, key: "2026-02", span: "year" }, 15)).toStrictEqual({
            from: "2026-01-15",
            to: "2027-01-14",
        });
        expect(rangeOf({ custom: {}, key: "2026-11", span: "all" }, 1)).toBeNull();
        expect(rangeOf({ custom: { from: "2026-03-02" }, key: "2026-11", span: "all" }, 1)).toStrictEqual({
            from: "2026-03-02",
            to: "9999-12-31",
        });
    });
});

describe("exportLines", () => {
    it("writes money out as negative, oldest first, with each fee on its own line", () => {
        const names = {
            account: (id: string | null) => id ?? "",
            category: (row: LedgerRow) => row.topId,
            currency: (row: LedgerRow) => ({ amount: row.original, currency: "USD" }),
            kind: { expense: "Expense", fee: "Fee", income: "Income", transfer: "Transfer" },
            merchant: (row: LedgerRow) => row.note,
        };
        const lines = exportLines(ledger, queryRows(ledger, query({ max: 600, min: 100 }), textOf), names);
        expect(lines).toStrictEqual([
            ["2026-11-05", "chase → savings", "", "chase", "Transfer", -500, "USD", -500],
            ["2026-11-05", "wire fee", "uncategorized", "chase", "Fee", -25, "USD", -25],
            ["2026-11-06", "amazon", "food", "chase", "Expense", -100, "USD", -100],
            ["2026-11-06", "foreign fee", "uncategorized", "chase", "Fee", -3, "USD", -3],
        ]);
    });

    it("leaves the ledger amount blank when no rate converts it, so a spreadsheet can't add it as zero", () => {
        const names = {
            account: () => "",
            category: () => "",
            currency: (row: LedgerRow) => ({ amount: row.original, currency: row.currency }),
            kind: { expense: "Expense", fee: "Fee", income: "Income", transfer: "Transfer" },
            merchant: () => "",
        };
        const [row] = queryRows(ledger, query({ max: 100, min: 100 }), textOf);
        const unpriced = { ...row, amount: 0, currency: "VES", fees: [], original: 5000, unvalued: true };
        expect(exportLines(ledger, [unpriced as never], names)[0]?.slice(5)).toStrictEqual([-5000, "VES", ""]);
    });

    it("quotes cells that hold commas, quotes or line breaks", () => {
        expect(csvOf([["Date", 'Joe\'s "diner", NYC', "a\nb", -3.5]])).toBe(
            'Date,"Joe\'s ""diner"", NYC","a\nb",-3.5\r\n'
        );
        expect(csvOf([["=HYPERLINK(1)", "-2+3", -2]])).toBe("'=HYPERLINK(1),'-2+3,-2\r\n");
    });
});

describe("transferMoves", () => {
    const fee = (accountId: string | null, amount: number) => ({ accountId, amount, id: `${accountId}-${amount}` });

    it("adds a fee from the sender to what left, in cents and without touching what arrived", () => {
        const move = { fees: [fee("chase", 0.1), fee("chase", 0.2)], fromId: "chase", sent: 500, sentCurrency: "USD" };
        expect(transferMoves(move as never, "USD")).toStrictEqual({ apart: [], sent: 500.3 });
    });

    it("keeps a fee apart when its currency or account differs, so bolivars never get dollars added", () => {
        const fromVes = { fees: [fee("bdv", 2)], fromId: "bdv", sent: 1000, sentCurrency: "VES" };
        const fromOther = { fees: [fee("amex", 2)], fromId: "chase", sent: 10, sentCurrency: "USD" };
        expect(transferMoves(fromVes as never, "USD")).toMatchObject({ apart: [{ amount: 2 }], sent: 1000 });
        expect(transferMoves(fromOther as never, "USD")).toMatchObject({ apart: [{ amount: 2 }], sent: 10 });
    });
});

it("keeps late Caracas spending in its own week and counts fees but neither pay nor transfer principal", () => {
    const rows = queryRows(ledger, query(), textOf);
    const week = weekSpending(ledger, rows, "2026-11-01");
    expect(week.spent).toBe(168);
    expect(week.days.map((day) => day.spent)).toStrictEqual([0, 0, 0, 0, 25, 103, 40]);
    const filtered = queryRows(ledger, query({ q: "amazon" }), textOf);
    expect(weekSpending(ledger, filtered, "2026-11-01").spent).toBe(103);
});
