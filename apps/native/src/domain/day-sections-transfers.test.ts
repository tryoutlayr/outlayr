import { describe, expect, it } from "vite-plus/test";

import { groupByDay } from "./day-sections";

const DAY = new Date(2026, 7, 9);

function row(amount: number, income: boolean, extra: Record<string, unknown> = {}) {
    return { amount, currency: "USD", date: DAY, day: DAY, income, ...extra };
}

describe("a transfer sits in the day's list without touching its total", () => {
    it("folds the fee each side charged under its transfer instead of listing them as rows", () => {
        const transfer = row(100, false, { excludedFromTotals: true, id: "t1", transferId: "t1" });
        const sent = row(15, false, { id: "sent", transferId: "t1" });
        const received = row(16.05, false, { id: "received", transferId: "t1" });
        const [section] = groupByDay([transfer, sent, received], "USD");
        if (section === undefined) {
            throw new Error("expected a section");
        }

        expect(section.data).toStrictEqual([{ ...transfer, fees: [sent, received] }]);
        expect(section.total).toBeCloseTo(-31.05);
    });
});
