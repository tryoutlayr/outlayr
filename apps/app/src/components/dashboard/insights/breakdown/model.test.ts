import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../../lib/dashboard-series-ledger";
import { categoryRow, ledgerBooks, transactionRow, transactionSplitRow } from "../../../../lib/test-ledger";
import { entryFlows, selectionFlows, flowsOf, splitByTag } from "./model";

const NOW = Date.parse("2026-10-20T15:00:00Z");

const entry = (
    localId: string,
    iso: string,
    amount: number,
    categoryId: string | null = null,
    income = false,
    note = ""
) =>
    transactionRow({
        accountId: "a",
        amount,
        amountUsd: amount,
        categoryId,
        date: Date.parse(iso),
        day: Date.parse(iso),
        income,
        localId,
        note,
    });

const category = (localId: string, name: string) =>
    categoryRow({
        localId,
        name,
    });

const books = (transactions: Doc<"transactions">[], categories: Doc<"categories">[] = []): LedgerBooks =>
    ledgerBooks({
        appMeta: [{ key: "timeZone", value: "UTC" }],
        categories,
        transactions,
    });

const MONTHS = ["04", "05", "06", "07", "08", "09", "10"] as const;
const FOOD = [100, 200, 300, 400, 500, 600, 700] as const;
const TAIL = Array.from({ length: 10 }, (_, index) => `c${String(index + 1).padStart(2, "0")}`);

const ledgerOf = (months: readonly string[], food: readonly number[], tail: readonly string[]) =>
    prepareLedger(
        books(
            [
                ...months.map((month) => entry(`rent-${month}`, `2026-${month}-01T12:00:00Z`, 1000, "rent")),
                ...months.flatMap((month, index) =>
                    // The food row steps up a hundred a month, so the usual is not the selected month.
                    entry(`food-${month}`, `2026-${month}-08T12:00:00Z`, food[index] ?? 0, "food")
                ),
                ...tail.map((id) => entry(`tail-${id}`, "2026-10-09T12:00:00Z", 10, id)),
            ],
            [category("rent", "Rent"), category("food", "Groceries"), ...tail.map((id) => category(id, id))]
        ),
        NOW
    );

const ledger = ledgerOf(MONTHS, FOOD, TAIL);

it("counts a split purchase once and sums only the selected category's parts in evidence", () => {
    const data = books(
        [entry("buy", "2026-10-05T12:00:00Z", 100)],
        [
            category("food", "Food"),
            category("travel", "Travel"),
            ...["dining", "groceries"].map((localId) => categoryRow({ localId, parentId: "food" })),
        ]
    );
    const splitLedger = prepareLedger(
        {
            ...data,
            transactionSplits: ["dining", "groceries", "travel"].map((categoryId, sortOrder) =>
                transactionSplitRow({
                    localId: categoryId,
                    transactionId: "buy",
                    categoryId,
                    sortOrder,
                    amount: sortOrder === 2 ? 40 : 30,
                })
            ),
        },
        NOW
    );
    const flows = selectionFlows(
        splitLedger,
        { accounts: [] },
        "2026-10-01",
        "2026-10-20",
        { category: null, dimension: "category", metric: "net" },
        { links: [], tags: [] },
        "food"
    );
    expect(entryFlows(flows).map(({ row, value }) => [row.id, value])).toEqual([["buy", -60]]);
});

describe("tagged spending", () => {
    it("counts an entry with two tags once as tagged and in both tags, and leaves out a tag taken off it", () => {
        const flows = flowsOf(ledger, { accounts: [] }, "spent", "2026-09-01", "2026-10-20", null);
        const link = (tagId: string, deletedAt: number | null = null) => ({
            deletedAt,
            tagId,
            transactionId: "food-10",
        });
        const tag = (localId: string) => ({ color: null, deletedAt: null, localId, name: localId, sortOrder: 0 });
        const split = splitByTag(ledger, flows, {
            links: [link("a"), link("b"), link("c", 1)],
            tags: [tag("a"), tag("b"), tag("c")],
        });

        expect(split.tagged).toHaveLength(1);
        expect(split.untagged).toHaveLength(flows.length - 1);
        expect(split.groups.map((group) => group.amount)).toEqual([700, 700]);
    });
});
