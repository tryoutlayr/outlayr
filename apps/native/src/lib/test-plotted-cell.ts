import type { PlottedCell } from "@/domain/goal-balance-series";

export function plottedCell(overrides: Partial<PlottedCell>): PlottedCell {
    return {
        plotDay: overrides.dateKey ?? "2026-08-01",
        amount: 0,
        amountUsd: 0,
        count: 1,
        currencyCode: "USD",
        dateKey: "2026-08-01",
        income: false,
        unconvertedAmount: 0,
        unconvertedCount: 0,
        ...overrides,
    };
}
