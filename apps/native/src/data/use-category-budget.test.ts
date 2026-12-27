// @vitest-environment jsdom
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { buildRateTable } from "@outlayr/money/valuation";
import { renderHook } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";

import { budgets, categories } from "@/db/schema";
import { migratedDatabase, storeMetaText } from "@/db/test-database";
import { buyLaptop } from "@/db/test-installments";

import { useCategoryBudget } from "./budgets";

const valuation = { displayCurrency: "USD", rates: buildRateTable([]) };

vi.mock("expo-localization", () => ({ getCalendars: () => [{ timeZone: "UTC" }], getLocales: () => [] }));
vi.mock("./use-valuation", () => ({ useValuation: () => valuation, useValuationIn: () => valuation }));

const NOW = new Date(2026, 9, 18, 15);

// The figure and the list under it both count the older purchase's installment when the setting is on.
test.each([
    ["true", 110],
    ["false", 0],
])("spends an older purchase's installment when counting by month is %s", async (setting, spent) => {
    const db = migratedDatabase();
    await db.insert(categories).values({ id: "tech", income: false, name: "Tech", updatedAt: NOW });
    await db.insert(budgets).values({
        amount: 500,
        categoryId: "tech",
        currency: "USD",
        dateCreated: new Date(2026, 9, 1),
        id: "budget",
        startDate: new Date(2026, 9, 1),
        type: BUDGET_TYPE.month,
        updatedAt: NOW,
    });
    await buyLaptop(db, new Date(2026, 6, 20, 9), [
        new Date(2026, 7, 20),
        new Date(2026, 9, 10),
        new Date(2026, 10, 10),
    ]);
    storeMetaText(db, "installmentsByMonth", setting);

    const { result, unmount } = await renderHook(() => useCategoryBudget(db, "budget", NOW.getTime()));

    expect(result.current.budget?.spent).toBe(spent);
    await unmount();
});
