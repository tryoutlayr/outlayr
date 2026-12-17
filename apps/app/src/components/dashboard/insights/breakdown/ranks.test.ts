import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../../lib/dashboard-series-ledger";
import { periodOf } from "../../../../lib/dashboard-series-period";
import { categoryRow, transactionRow } from "../../../../lib/test-ledger";
import { spanLinkOf } from "../flow/links";
import { niceScale } from "./chart";
import { selectionFlows } from "./model";
import { headlineOf, rankChartOf } from "./ranks";
import { patched, selectionSpan, viewOf } from "./search";

const NOW = Date.parse("2026-04-20T15:00:00Z");
const NO_TAGS = { links: [], tags: [] };
const SCOPE = { accounts: [] };

const entry = (localId: string, iso: string, amount: number, categoryId: string) =>
    transactionRow({
        accountId: "a",
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(iso),
        day: Date.parse(iso),
        localId,
    });

const books = (transactions: Doc<"transactions">[], categories: Doc<"categories">[]): LedgerBooks => ({
    accounts: [],
    appMeta: [{ key: "timeZone", value: "UTC" }],
    budgetPlans: [],
    budgets: [],
    categories,
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    savingsGoals: [],
    transactionSplits: [],
    transactions,
    transfers: [],
});

const ledgerOf = (entries: [string, string, number, string][], ids: string[]) =>
    prepareLedger(
        books(
            entries.map(([localId, iso, amount, categoryId]) => entry(localId, iso, amount, categoryId)),
            ids.map((id) => categoryRow({ localId: id, name: id }))
        ),
        NOW
    );

const query = { category: null, dimension: "category", metric: "spent" } as const;

describe("rank chart series", () => {
    it("keeps a scrubbed month in evidence and Transactions after a search round trip", () => {
        const ledger = ledgerOf(
            [
                ["march", "2026-03-10T12:00:00Z", 60, "food"],
                ["april", "2026-04-10T12:00:00Z", 90, "food"],
            ],
            ["food"]
        );
        const span = periodOf("2026-04", 1);
        const chart = rankChartOf(ledger, SCOPE, span, query, NO_TAGS);
        const view = viewOf(patched({}, { selected: "food", column: "2026-03" }));
        const selected = selectionSpan(chart.columns, view.column, span);
        const range = spanLinkOf(selected, ledger.today);
        expect(range).toEqual({ from: "2026-03-01", to: "2026-03-31" });
        expect(
            selectionFlows(ledger, SCOPE, range.from, range.to, query, NO_TAGS, view.selected ?? "").map(
                ({ row }) => row.id
            )
        ).toEqual(["march"]);
    });

    it("keeps zero on a finite amount axis when every visible total is zero", () => {
        const { low, high, ticks } = niceScale(0, 0);
        expect(high).toBeGreaterThan(low);
        expect(ticks).toContain(0);
    });

    it("ranks spending above an equal net refund without reporting a tie", () => {
        const ledger = ledgerOf(
            [
                ["refund", "2026-04-01T12:00:00Z", -100, "a"],
                ["purchase", "2026-04-02T12:00:00Z", 100, "b"],
            ],
            ["a", "b"]
        );
        const chart = rankChartOf(ledger, SCOPE, periodOf("2026-04", 1), query, NO_TAGS);
        expect(chart.series.map((series) => [series.latestAmount, series.latestRank])).toEqual([
            [100, 1],
            [-100, 2],
        ]);
        expect(headlineOf(chart)?.kind).not.toBe("tie");
    });

    it("ranks positive net above an equal loss without claiming a shared amount", () => {
        const ledger = prepareLedger(
            books(
                [
                    entry("spent", "2026-04-01T12:00:00Z", 100, "a"),
                    { ...entry("earned", "2026-04-02T12:00:00Z", 100, "b"), income: true },
                ],
                ["a", "b"].map((id) => categoryRow({ localId: id, name: id }))
            ),
            NOW
        );
        const chart = rankChartOf(ledger, SCOPE, periodOf("2026-04", 1), { ...query, metric: "net" }, NO_TAGS);
        expect(chart.series.map((series) => [series.latestAmount, series.latestRank])).toEqual([
            [100, 1],
            [-100, 2],
        ]);
    });

    // Competition ranking has to share a rank on a tie and skip the next one, or Market reads as second.
    it("shares a rank on equal amounts and keeps the prior order for tied reading order", () => {
        const ledger = ledgerOf(
            [
                ["feb-b", "2026-02-05T12:00:00Z", 100, "b"],
                ["feb-a", "2026-02-06T12:00:00Z", 90, "a"],
                ["feb-c", "2026-02-07T12:00:00Z", 80, "c"],
                ["mar-a", "2026-03-05T12:00:00Z", 100, "a"],
                ["mar-b", "2026-03-06T12:00:00Z", 100, "b"],
                ["mar-c", "2026-03-07T12:00:00Z", 80, "c"],
            ],
            ["a", "b", "c"]
        );
        const chart = rankChartOf(ledger, SCOPE, periodOf("2026-03", 1), query, NO_TAGS);
        const latest = chart.series.filter((each) => each.latestRank !== null);

        expect(latest.map((each) => [each.id, each.ranks.at(-1)])).toEqual([
            ["b", 1],
            ["a", 1],
            ["c", 3],
        ]);
    });

    // A category with no entries in a month must break its path instead of plotting an invented zero.
    it("leaves a missing month null and breaks the category's path there", () => {
        const ledger = ledgerOf(
            [
                ["a-jan", "2026-01-05T12:00:00Z", 100, "a"],
                ["b-jan", "2026-01-06T12:00:00Z", 50, "b"],
                ["a-feb", "2026-02-05T12:00:00Z", 120, "a"],
                ["a-mar", "2026-03-05T12:00:00Z", 60, "a"],
                ["b-mar", "2026-03-06T12:00:00Z", 80, "b"],
            ],
            ["a", "b"]
        );
        const chart = rankChartOf(ledger, SCOPE, periodOf("2026-03", 1), query, NO_TAGS);
        const b = chart.series.find((each) => each.id === "b");

        expect(chart.columns.map((column) => column.key)).toEqual(["2026-01", "2026-02", "2026-03"]);
        expect(b?.values).toEqual([50, null, 80]);
        expect(b?.ranks).toEqual([2, null, 1]);
    });

    // Folding after seven keeps the chart readable while leaving every folded amount reachable.
    it("folds after seven and swaps a selected folded category with row seven", () => {
        const ids = Array.from({ length: 9 }, (_, index) => `c${index + 1}`);
        const ledger = ledgerOf(
            ids.flatMap((id, index) => [
                [`feb-${id}`, `2026-02-${String(index + 1).padStart(2, "0")}T12:00:00Z`, 900 - index * 100, id],
                [`mar-${id}`, `2026-03-${String(index + 1).padStart(2, "0")}T12:00:00Z`, 900 - index * 100, id],
            ]),
            ids
        );
        const chart = rankChartOf(ledger, SCOPE, periodOf("2026-03", 1), query, NO_TAGS);

        expect(chart.visible.map((each) => each.id)).toEqual(["c1", "c2", "c3", "c4", "c5", "c6", "c7"]);
        expect(chart.maxRank).toBe(7);
        expect(chart.remaining.map((each) => [each.id, each.latestAmount])).toEqual([
            ["c8", 200],
            ["c9", 100],
        ]);

        const swapped = rankChartOf(ledger, SCOPE, periodOf("2026-03", 1), { ...query, selected: "c9" }, NO_TAGS);

        expect(swapped.visible.map((each) => each.id)).toContain("c9");
        expect(swapped.visible).toHaveLength(7);
        expect(swapped.maxRank).toBe(9);
        expect(swapped.visible.map((each) => each.id)).not.toContain("c7");
        expect(swapped.remaining.map((each) => each.id)).toContain("c7");
    });

    // A first month must not draw multi-period rank lines or a rank mover.
    it("uses a single-period chart and a leader headline when there is only one month", () => {
        const ledger = ledgerOf(
            [
                ["mar-rent", "2026-03-02T12:00:00Z", 1500, "rent"],
                ["mar-food", "2026-03-05T12:00:00Z", 660, "food"],
                ["mar-travel", "2026-03-08T12:00:00Z", 600, "travel"],
            ],
            ["rent", "food", "travel"]
        );
        const chart = rankChartOf(ledger, SCOPE, periodOf("2026-03", 1), query, NO_TAGS);
        const headline = headlineOf(chart);

        expect(chart.singlePeriod).toBe(true);
        expect(chart.columns.map((column) => column.key)).toEqual(["2026-03"]);
        expect(chart.visible.map((each) => each.id)).toEqual(["rent", "food", "travel"]);
        expect(headline?.kind).toBe("single");
        if (headline?.kind === "single") {
            expect(headline.leader.id).toBe("rent");
            expect(headline.amount).toBe(1500);
        }
    });
});
