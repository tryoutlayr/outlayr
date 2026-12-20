import { describe, expect, it } from "vite-plus/test";

import { balanceCheckOf, projectBalance, statementVerdict, totalsByCurrency } from "./done-totals";

const rows = [
    { amount: 10, categoryId: "food", currency: "USD", income: false },
    { amount: 5, categoryId: "food", currency: "USD", income: false },
    { amount: 3, categoryId: "pay", currency: "USD", income: true },
    { amount: 300, categoryId: "food", currency: "VES", income: false },
    { amount: 200, categoryId: "pay", currency: "VES", income: true },
];

describe("totalsByCurrency", () => {
    it("keeps each currency's spent, received, net and shares apart", () => {
        const [usd, ves] = totalsByCurrency(rows);
        if (!usd || !ves) {
            throw new Error("expected both currencies");
        }
        expect(usd.currency).toBe("USD");
        expect(usd.out).toBe(15);
        expect(usd.in).toBe(3);
        expect(usd.net).toBe(-12);
        expect(usd.categories[0]).toMatchObject({ amount: 15, count: 2, id: "food", share: 1 });

        expect(ves.currency).toBe("VES");
        expect(ves.out).toBe(300);
        expect(ves.in).toBe(200);
        expect(ves.net).toBe(-100);
        expect(ves.categories.map((category) => category.share)).toEqual([1]);
    });

    it("splits spending shares inside one currency", () => {
        const [usd] = totalsByCurrency([
            ...rows.slice(0, 2),
            { amount: 5, categoryId: null, currency: "USD", income: false },
        ]);
        if (!usd) {
            throw new Error("expected USD");
        }
        expect(usd.out).toBe(20);
        expect(usd.categories.map((category) => [category.id, category.share])).toEqual([
            ["food", 0.75],
            [null, 0.25],
        ]);
    });
});

describe("projectBalance", () => {
    const project = (selection: Parameters<typeof projectBalance>[2]) => projectBalance(1453.58, "USD", selection, 1);
    it("includes rows through ledger now but leaves future spending out of the held balance", () => {
        expect(
            project([
                { at: 1, amount: 20, currency: "USD", income: true },
                { at: 2, amount: 10, currency: "USD", income: false },
            ])?.net
        ).toBe(20);
    });
    const included = [
        { at: 1, amount: 450, currency: "USD", income: true },
        { at: 1, amount: 48.2, currency: "USD", income: false },
        { at: 1, amount: 17.8, currency: "USD", income: false },
        { at: 1, amount: 30, currency: "USD", income: false },
        { at: 1, amount: 4.5, currency: "USD", income: false },
        { at: 1, amount: 22.5, currency: "USD", income: false },
        { at: 1, amount: 27, currency: "USD", income: false },
    ];

    it("adds only the rows handed in, so a skipped row stays out", () => {
        expect(project(included)).toEqual({
            after: 1753.58,
            before: 1453.58,
            net: 300,
        });
        const withoutSkipped = included.filter((row) => row.amount !== 27);
        expect(project(withoutSkipped)?.after).toBe(1780.58);
    });

    it("counts a duplicate the user imported anyway", () => {
        const forced = [...included, { at: 1, amount: 42, currency: "USD", income: false }];
        expect(project(forced)).toEqual({
            after: 1711.58,
            before: 1453.58,
            net: 258,
        });
    });

    it("leaves the balance unchanged when every row is excluded", () => {
        expect(project([])).toEqual({ after: 1453.58, before: 1453.58, net: 0 });
    });

    it("refuses to add a row in another currency to the account's balance", () => {
        expect(project([...included, { at: 1, amount: 100, currency: "VES", income: false }])).toBeNull();
        expect(project([{ at: 1, amount: 100, currency: null, income: false }])?.after).toBe(1353.58);
    });
});

describe("statementVerdict", () => {
    it("reads a difference under half a cent as a match and nothing as no statement", () => {
        expect(statementVerdict(1753.58, null)).toBeNull();
        expect(statementVerdict(1753.58, { end: 1753.58, start: 1453.58 })).toEqual({ end: 1753.58, off: 0 });
        expect(statementVerdict(1753.58, { end: 1711.58, start: 1453.58 })).toEqual({ end: 1711.58, off: 42 });
        expect(statementVerdict(1711.58, { end: 1753.58, start: 1453.58 })?.off).toBe(-42);
    });
});

describe("balanceCheckOf", () => {
    it("takes the balance check away for a repaired row that already landed in another currency", () => {
        // The row is no longer pending after the repair succeeds, so only the saved rows can still see it.
        expect(balanceCheckOf([{ currency: "VES" }], [], "USD")).toBe(false);
        expect(balanceCheckOf([{ currency: "USD" }], [{ currency: null }], "USD")).toBe(true);
    });
});
