// @vitest-environment jsdom
import { buildRateTable } from "@outlayr/money/valuation";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import { migratedDatabase, storeMetaText } from "@/db/test-database";
import { buyLaptop } from "@/db/test-installments";

import { useInsights } from "./use-insights";

const mockUseValuation = vi.fn();

vi.mock<Partial<typeof import("@/i18n/context")>>(import("@/i18n/context"), () => ({
    useLanguage: () => ({ language: "en" }),
}));

vi.mock("./use-valuation", () => ({
    useValuation: () => mockUseValuation(),
}));

const NOW = new Date(Date.UTC(2026, 6, 15, 12));

async function seedPendingCustom(db: Database): Promise<void> {
    await db.insert(categories).values({ id: "food", income: false, name: "Food", updatedAt: NOW });
    await db.insert(transactions).values({
        amount: 40,
        amountUsd: null,
        categoryId: "food",
        currency: "VES",
        date: NOW,
        day: NOW,
        exchangeRate: null,
        exchangeRateType: "custom",
        id: "pending-custom",
        income: false,
        month: NOW,
        updatedAt: NOW,
    });
}

describe("useInsights pending custom valuation", () => {
    it("excludes pending custom from a foreign-currency screen total", async () => {
        const db = migratedDatabase();
        await seedPendingCustom(db);
        mockUseValuation.mockReturnValue({ displayCurrency: "EUR", rates: buildRateTable([]) });

        const { result, unmount } = await renderHook(() => useInsights(db, NOW.getTime(), "month", "spent"));

        expect(result.current.rows).toHaveLength(1);
        expect(result.current.rows[0]?.amount).toBe(0);
        expect(result.current.rows[0]?.unvalued).toBe(true);
        expect(result.current.spent).toBe(0);
        expect(result.current.exact).toBe(false);
        await unmount();
    });
});

describe("useInsights with installments counted by month", () => {
    const day = (month: number, date: number) => new Date(Date.UTC(2026, month, date, 12));

    it.each([
        ["true", 110],
        ["false", 0],
    ])("reads a purchase older than both windows when the setting is %s", async (setting, spent) => {
        const db = migratedDatabase();
        await db.insert(categories).values({ id: "tech", income: false, name: "Tech", updatedAt: NOW });
        await buyLaptop(db, day(3, 20), [day(4, 10), day(6, 10), day(7, 10)]);
        storeMetaText(db, "installmentsByMonth", setting);
        mockUseValuation.mockReturnValue({ displayCurrency: "USD", rates: buildRateTable([]) });

        const { result, unmount } = await renderHook(() => useInsights(db, NOW.getTime(), "month", "spent"));

        expect(result.current.spent).toBe(spent);
        expect(result.current.breakdown.map(({ amount, id }) => [id, amount])).toStrictEqual(
            spent === 0 ? [] : [["tech", spent]]
        );
        expect(result.current.entries.filter(({ date }) => date >= result.current.start)).toHaveLength(0);
        await unmount();
    });
});
