import { describe, expect, it } from "vite-plus/test";

import { draftSchedule } from "./installment-draft";
import { startingDraft, withSaidTerms } from "./installment-start";
import type { SaidTerms } from "./installment-start";

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);

describe("withSaidTerms", () => {
    const amounts = (app: string, said: SaidTerms, price: number) => {
        const draft = withSaidTerms(startingDraft({ kind: "liability", name: app }, [], null), said, price, "USD");
        return draftSchedule(draft, price, day(2026, 10, 14), "USD")?.map(({ amount }) => amount);
    };

    it("keeps the app's own upfront when only the number of installments was said", () => {
        expect(amounts("Cashea", { count: 6 }, 300)).toStrictEqual([180, 20, 20, 20, 20, 20, 20]);
    });

    it("counts today's payment among those said when the app takes the first one today", () => {
        expect(amounts("Klarna", { count: 4 }, 200)).toStrictEqual([50, 50, 50, 50]);
        expect(amounts("Klarna", { count: 4, each: 50 }, 200)).toStrictEqual([50, 50, 50, 50]);
        expect(amounts("Klarna", { count: 4, each: 55 }, 200)).toStrictEqual([55, 55, 55, 55]);
        expect(amounts("Klarna", { count: 3, upfront: { amount: 80 } }, 200)).toStrictEqual([80, 40, 40, 40]);
    });

    it("takes the upfront from what the installments said leave of the price", () => {
        expect(amounts("Cashea", { count: 6, each: 50 }, 300)).toStrictEqual([50, 50, 50, 50, 50, 50]);
        expect(amounts("Cashea", { count: 3, each: 200 }, 1000)).toStrictEqual([400, 200, 200, 200]);
        expect(amounts("Klarna", { count: 4, each: 50 }, 300)).toStrictEqual([100, 50, 50, 50, 50]);
    });

    it("reads installments said in whole units as an even split, and a dearer one as fees", () => {
        expect(amounts("Visa", { count: 3, each: 33 }, 100)?.reduce((sum, amount) => sum + amount)).toBeCloseTo(100);
        expect(amounts("Visa", { count: 6, each: 55 }, 300)).toStrictEqual([55, 55, 55, 55, 55, 55]);
    });

    it("covers the whole price when only the size of an installment was said", () => {
        expect(amounts("Visa", { each: 50 }, 300)).toStrictEqual([50, 50, 50, 50, 50, 50]);
        expect(amounts("Cashea", { each: 20 }, 300)).toStrictEqual([180, 20, 20, 20, 20, 20, 20]);
    });
});
