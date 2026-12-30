import { analyzeSnapshot } from "@outlayr/importer/analysis";
import { defaultChoices, keepModeCategories } from "@outlayr/importer/defaults";
import { buildImportPlan } from "@outlayr/importer/plan";
import type { OutlayrLedgerState } from "@outlayr/importer/types";
import { describe, expect, it } from "vite-plus/test";

import { emptyLedger, openMoneyManagerSnapshot } from "@/lib/test-money-manager";

describe("buildImportPlan", () => {
    it("books a foreign entry on a non-USD account at what the account was charged", () => {
        const base = openMoneyManagerSnapshot();
        const snap = {
            ...base,
            accounts: base.accounts.map((account) =>
                account.uid === "visa" ? { ...account, currency: "COP" } : account
            ),
            entries: base.entries.map((entry) =>
                entry.uid === "e-cop" ? { ...entry, accountAmount: 76_481, amount: 20.8, currency: "USD" } : entry
            ),
        };
        const analysis = analyzeSnapshot(snap, emptyLedger);
        const plan = buildImportPlan(snap, analysis, defaultChoices(snap, analysis, emptyLedger), emptyLedger);
        expect(plan.entries.find((entry) => entry.note === "Trip")).toMatchObject({
            amount: 76_481,
            currency: "COP",
            exchangeRate: 76_481 / 20.8,
        });
    });

    it("folds duplicates, turns pairs and a one-sided transfer into the right rows, and freezes a foreign rate", () => {
        const snap = openMoneyManagerSnapshot();
        const analysis = analyzeSnapshot(snap, emptyLedger);
        const plan = buildImportPlan(snap, analysis, defaultChoices(snap, analysis, emptyLedger), emptyLedger);

        expect(plan.accounts.map((account) => account.key)).toStrictEqual(["cash", "visa", "zinli", "spare"]);
        expect(plan.accounts.find((account) => account.key === "visa")?.kind).toBe("liability");
        expect(plan.accounts.find((account) => account.key === "zinli")?.expectedBalance).toBe(105);
        expect(plan.accounts.find((account) => account.key === "spare")).toMatchObject({
            expectedBalance: 5,
            initialBalance: 5,
        });
        expect(plan.accounts.find((account) => account.key === "cash")?.initialBalance).toBe(0);
        expect(plan.entries.find((entry) => entry.note === "Snack")?.accountKey).toBe("zinli");
        expect(plan.entries.find((entry) => entry.currency === "COP")?.exchangeRate).toBeCloseTo(76_481 / 20.8);
        expect(plan.entries.find((entry) => entry.note === "Market")?.exchangeRate).toBeNull();
        expect(plan.entries.find((entry) => entry.note === "Transfer Old")).toMatchObject({
            accountKey: "cash",
            amount: 30,
            categoryKey: null,
            income: true,
        });
        expect(plan.transfers).toStrictEqual(
            expect.arrayContaining([
                expect.objectContaining({ fromAccountKey: "cash", fromAmount: 20, toAccountKey: "visa" }),
                expect.objectContaining({ fromAccountKey: "cash", fromAmount: 10, toAccountKey: "zinli" }),
            ])
        );
        expect(plan.entries).toHaveLength(9);
        expect(plan.transfers).toHaveLength(2);
        expect(plan.categories.map((category) => category.name)).toStrictEqual([
            "Mercado",
            "Transporte",
            "Parking",
            "Sueldo",
            "Allowance",
        ]);
        expect(plan.categories.find((category) => category.name === "Parking")?.parent).toStrictEqual({
            key: "preset:out:Transport",
        });
        expect(plan.budgets).toStrictEqual([
            { amount: 500, categoryKey: "preset:out:Groceries", currency: "USD" },
            { amount: 100, categoryKey: "mm:allowance", currency: "USD" },
        ]);
        expect(plan.ledgerCurrency).toBe("USD");
    });

    it("drops rows on or after the overlap day and skips a budget the ledger already has", () => {
        const snap = openMoneyManagerSnapshot();
        const overlapLedger: OutlayrLedgerState = {
            ...emptyLedger,
            entries: [
                {
                    accountId: null,
                    amount: 1,
                    currency: "USD",
                    date: new Date(2024, 2, 10, 9).getTime(),
                    income: false,
                },
            ],
        };
        const overlap = analyzeSnapshot(snap, overlapLedger);
        const cutoff = buildImportPlan(snap, overlap, defaultChoices(snap, overlap, overlapLedger), overlapLedger);
        expect(cutoff.transfers.some((transfer) => transfer.fromAmount === 20)).toBe(false);
        expect(cutoff.transfers).toHaveLength(1);
        expect(cutoff.entries.some((entry) => entry.note === "Transfer Old")).toBe(true);
        expect(cutoff.entries.some((entry) => entry.note === "" && entry.amount === 7)).toBe(false);
        expect(cutoff.entries).toHaveLength(8);

        const budgeted: OutlayrLedgerState = {
            ...emptyLedger,
            budgetCategoryIds: ["g1"],
            categories: [
                {
                    color: "#53915A",
                    customName: false,
                    icon: "ShoppingCart01",
                    id: "g1",
                    income: false,
                    name: "Groceries",
                    parentId: null,
                    preset: null,
                },
            ],
        };
        const analysis = analyzeSnapshot(snap, budgeted);
        const plan = buildImportPlan(snap, analysis, defaultChoices(snap, analysis, budgeted), budgeted);
        expect(plan.budgets).toStrictEqual([{ amount: 100, categoryKey: "mm:allowance", currency: "USD" }]);
        expect(keepModeCategories(snap, analysis, emptyLedger).mercado).toStrictEqual({ kind: "new" });
    });

    it("renames an untouched preset category to the one source category name landing on it", () => {
        const snap = openMoneyManagerSnapshot();
        const seeded = (customName: boolean): OutlayrLedgerState => ({
            ...emptyLedger,
            categories: [
                {
                    color: "#53915A",
                    customName,
                    icon: "ShoppingCart01",
                    id: "g1",
                    income: false,
                    name: "Groceries",
                    parentId: null,
                    preset: "Groceries",
                },
            ],
        });
        const plan = (ledger: OutlayrLedgerState, merge = false) => {
            const analysis = analyzeSnapshot(snap, ledger);
            const choices = defaultChoices(snap, analysis, ledger);
            if (merge) {
                choices.categories.transporte = { categoryId: "g1", kind: "existing" };
            }
            return buildImportPlan(snap, analysis, choices, ledger).categories.find(
                (category) => category.existingId === "g1"
            );
        };

        expect(plan(seeded(false))).toMatchObject({ name: "Mercado", renamesExisting: true });
        expect(plan(seeded(true))).toMatchObject({ name: "Groceries" });
        expect(plan(seeded(true))?.renamesExisting).toBeUndefined();
        expect(plan(seeded(false), true)?.renamesExisting).toBeUndefined();
    });

    it("uses noon when the write timestamp falls on another local day", () => {
        const snap = openMoneyManagerSnapshot();
        const market = snap.entries.find((entry) => entry.uid === "e-mercado");
        if (market == null) {
            throw new Error("missing market entry");
        }
        market.createdAt = new Date(2024, 2, 1, 15, 4).getTime();
        const analysis = analyzeSnapshot(snap, emptyLedger);
        const plan = buildImportPlan(snap, analysis, defaultChoices(snap, analysis, emptyLedger), emptyLedger);
        const imported = plan.entries.find((entry) => entry.note === "Market");
        expect(imported?.date.getFullYear()).toBe(2024);
        expect(imported?.date.getMonth()).toBe(2);
        expect(imported?.date.getDate()).toBe(2);
        expect(imported?.date.getHours()).toBe(12);
        const lot = plan.entries.find((entry) => entry.note === "Lot");
        expect(lot?.date.getHours()).toBe(15);
        expect(lot?.date.getMinutes()).toBe(4);
    });
});
