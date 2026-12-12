import { describe, expect, it } from "vite-plus/test";

import type { LedgerBooks } from "@/lib/ledger-books";

import { prepareLedger } from "../../../lib/dashboard-series-ledger";
import type { FoldedRow } from "../home/rows";
import { merchantGroupsOf, sortMerchantGroups, SPENDING_FIRST } from "./merchant-groups-model";
import type { MerchantGroup } from "./merchant-groups-model";
import { queryRows } from "./model";

const NOW = Date.parse("2026-11-20T15:00:00Z");

const envelope = (localId: string, seq: number) => ({
    deletedAt: null,
    deviceId: "device",
    localId,
    seq,
    updatedAt: 0,
    userId: "owner",
});

const category = (localId: string) => ({
    ...envelope(localId, 1),
    color: "#000000",
    emoji: null,
    icon: null,
    income: false,
    name: localId,
    parentId: null,
    sortOrder: 0,
});

const account = (localId: string, currency: string) => ({
    ...envelope(localId, 1),
    currency,
    initialBalance: 0,
    initialBalanceDate: 0,
    name: localId,
});

const entry = (localId: string, iso: string, amount: number, extra: Record<string, unknown> = {}) => ({
    ...envelope(localId, 1),
    accountId: "chase",
    amount,
    amountUsd: amount,
    categoryId: "food",
    currency: "USD",
    date: Date.parse(iso),
    day: 0,
    exchangeRate: null,
    income: false,
    note: localId,
    onceRecurring: false,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: 0,
    ...extra,
});

const ledger = prepareLedger(
    {
        accounts: [account("chase", "USD"), account("savings", "USD")],
        appMeta: [{ key: "timeZone", value: "America/Caracas" }],
        budgetPlans: [],
        budgets: [],
        categories: [category("food"), category("home")],
        exchangeRates: [],
        installmentAllocations: [],
        installmentPlans: [],
        installments: [],
        savingsGoals: [],
        transactionSplits: [],
        mainBudget: [],
        outsideMoves: [],
        outsidePayments: [],
        transactions: [
            entry("uber1", "2026-11-03T14:00:00Z", 20, { note: "Uber ride" }),
            entry("uber2", "2026-11-05T14:00:00Z", 10, { note: "UBER RIDE" }),
            entry("uber3", "2026-11-01T14:00:00Z", 5, { note: "  Uber ride  " }),
            entry("uber fee", "2026-11-03T14:00:00Z", 2, {
                categoryId: null,
                feeForId: "uber1",
                note: "Fee · Uber ride",
            }),
            entry("whole1", "2026-11-02T14:00:00Z", 50, { categoryId: "home", note: "Whole Foods" }),
            entry("whole2", "2026-11-04T14:00:00Z", 50, { categoryId: "home", note: "Whole Foods" }),
            entry("groceries", "2026-11-06T14:00:00Z", 4, { categoryId: null, note: "groceries" }),
            entry("wire fee", "2026-11-05T14:00:00Z", 3, {
                categoryId: null,
                note: "wire fee",
                transferId: "move",
            }),
        ],
        transfers: [
            {
                ...envelope("move", 1),
                date: Date.parse("2026-11-05T14:00:00Z"),
                fromAccountId: "chase",
                fromAmount: 500,
                fromAmountUsd: 500,
                fromCurrency: "USD",
                note: "",
                toAccountId: "savings",
                toAmount: 500,
                toCurrency: "USD",
            },
        ],
    } as unknown as LedgerBooks,
    NOW
);

const textOf = (row: FoldedRow) => ("fromId" in row ? "" : row.note);
const listed = queryRows(
    ledger,
    {
        accounts: [],
        categories: [],
        max: null,
        min: null,
        q: "",
        range: { from: "2026-11-01", to: "2026-11-30" },
        sort: "newest",
        type: "expenses",
    },
    textOf
);
const labels = (groups: readonly MerchantGroup[]) => groups.map((group) => (group.unlabelled ? "(none)" : group.name));
const groupNamed = (groups: readonly MerchantGroup[], name: string) => {
    const found = groups.find((group) => group.name === name);
    if (!found) {
        throw new Error(`missing group ${name}`);
    }
    return found;
};

describe("merchantGroupsOf", () => {
    it("groups the trimmed merchant note without case and keeps a blank note apart from its category", () => {
        const view = merchantGroupsOf(
            ledger,
            listed.toSorted((left, right) => left.at - right.at)
        );

        expect(labels(view.groups).toSorted()).toStrictEqual(["(none)", "Uber ride", "Whole Foods", "groceries"]);
        expect(groupNamed(view.groups, "Uber ride")).toMatchObject({ charges: 3, unlabelled: false });
        expect(groupNamed(view.groups, "groceries")).toMatchObject({ categoryId: "uncategorized", unlabelled: false });
        expect(view.groups.find((group) => group.unlabelled)).toMatchObject({
            charges: 1,
            name: "",
            unlabelled: true,
        });
    });

    it("counts a fee once under its charge and an orphan fee in the unlabelled group", () => {
        const view = merchantGroupsOf(ledger, listed);

        expect(groupNamed(view.groups, "Uber ride").spent).toBe(37);
        expect(groupNamed(view.groups, "Whole Foods").spent).toBe(100);
        expect(view.groups.find((group) => group.unlabelled)?.spent).toBe(3);
        expect(view).toMatchObject({ expenses: 7, total: 144 });
    });

    it("does not count a fee again when it also arrives as its own row", () => {
        const fee = ledger.rows.find((row) => row.id === "uber fee");
        if (!fee) {
            throw new Error("missing fee row");
        }
        const view = merchantGroupsOf(ledger, [...listed, { ...fee, fees: [] }]);

        expect(groupNamed(view.groups, "Uber ride")).toMatchObject({ charges: 3, spent: 37 });
        expect(view.total).toBe(144);
    });

    it("keeps the group total and its share in the ledger currency", () => {
        const view = merchantGroupsOf(ledger, listed);
        const shares = view.groups.reduce((sum, group) => sum + group.share, 0);

        expect(view.groups.reduce((sum, group) => sum + group.spent, 0)).toBe(view.total);
        expect(shares).toBeCloseTo(1);
        expect(groupNamed(view.groups, "Uber ride").average).toBeCloseTo(37 / 3);
    });

    it("takes the latest activity from the newest charge, not from the list's order", () => {
        const view = merchantGroupsOf(ledger, listed);

        expect(groupNamed(view.groups, "Uber ride")).toMatchObject({ latestDay: "2026-11-05" });
        expect(groupNamed(view.groups, "Whole Foods")).toMatchObject({ latestDay: "2026-11-04" });
        expect(view.groups.find((group) => group.unlabelled)).toMatchObject({ latestDay: "2026-11-05" });
    });
});

describe("sortMerchantGroups", () => {
    const view = merchantGroupsOf(ledger, listed);

    it("sorts by spending, frequency or latest activity", () => {
        expect(labels(sortMerchantGroups(view.groups, SPENDING_FIRST, "en"))).toStrictEqual([
            "Whole Foods",
            "Uber ride",
            "groceries",
            "(none)",
        ]);
        expect(labels(sortMerchantGroups(view.groups, { by: "frequency", desc: true }, "en"))).toStrictEqual([
            "Uber ride",
            "Whole Foods",
            "groceries",
            "(none)",
        ]);
        expect(labels(sortMerchantGroups(view.groups, { by: "latest", desc: true }, "en"))).toStrictEqual([
            "groceries",
            "Uber ride",
            "(none)",
            "Whole Foods",
        ]);
    });

    it("reverses the order without changing which groups exist", () => {
        expect(labels(sortMerchantGroups(view.groups, { by: "spending", desc: false }, "en"))).toStrictEqual([
            "(none)",
            "groceries",
            "Uber ride",
            "Whole Foods",
        ]);
    });
});
