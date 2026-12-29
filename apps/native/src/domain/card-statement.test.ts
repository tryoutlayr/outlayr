import type { RateTable } from "@outlayr/money/valuation";
import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { notYetBilled, statementBalance, statementCycle } from "./card-statement";
import type { PlottedCell } from "./goal-balance-series";

const NO_RATES: RateTable = { earliest: () => null, get: () => null, p2p: () => null };
const CARD = { currency: "USD", initialBalance: 0 };

function cell(plotDay: string, amount: number, income: boolean): PlottedCell {
    return {
        amount,
        amountUsd: amount,
        currencyCode: "USD",
        dateKey: plotDay,
        income,
        plotDay,
        unconvertedCount: 0,
    } as PlottedCell;
}

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);
const at = (year: number, month: number, date: number) => new Date(year, month - 1, date, 15).getTime();

describe("a card's statement cycle", () => {
    it("keeps a 31st close open through the last minute of February in Caracas", () => {
        const home = namedZone("America/Caracas");
        if (!home) {
            throw new Error("missing Caracas zone");
        }
        const card = { paymentDay: 30, statementDay: 31 };
        const march = Date.parse("2027-03-01T04:00:00Z");
        expect(statementCycle(card, march - 1, home).closedOn).toStrictEqual(new Date("2027-01-31T04:00:00Z"));
        expect(statementCycle(card, march, home)).toStrictEqual({
            closedOn: new Date("2027-02-28T04:00:00Z"),
            dueOn: new Date("2027-03-30T04:00:00Z"),
            nextCloseOn: new Date("2027-03-31T04:00:00Z"),
            scheduledDueOn: new Date("2027-03-30T04:00:00Z"),
        });
        const moved = (statementDueOn: string) => statementCycle({ ...card, statementDueOn }, march, home).dueOn;
        expect(moved("2027-03-31")).toStrictEqual(new Date("2027-03-31T04:00:00Z"));
        expect(moved("2027-04-01")).toStrictEqual(new Date("2027-03-30T04:00:00Z"));
    });

    it("is due the month after it closes when the payment day comes first", () => {
        expect(statementCycle({ paymentDay: 10, statementDay: 25 }, at(2026, 11, 2))).toStrictEqual({
            closedOn: day(2026, 10, 25),
            dueOn: day(2026, 11, 10),
            nextCloseOn: day(2026, 11, 25),
            scheduledDueOn: day(2026, 11, 10),
        });
    });

    it("keeps the closing day open until it ends", () => {
        expect(statementCycle({ paymentDay: 10, statementDay: 25 }, at(2026, 10, 25)).closedOn).toStrictEqual(
            day(2026, 9, 25)
        );
    });

    it("is due the same month when the payment day comes after the close", () => {
        const cycle = statementCycle({ paymentDay: 28, statementDay: 5 }, at(2027, 1, 3));
        expect(cycle.closedOn).toStrictEqual(day(2026, 12, 5));
        expect(cycle.dueOn).toStrictEqual(day(2026, 12, 28));
    });
});

describe("what a card's statement asks for", () => {
    const closedOn = day(2026, 10, 25);

    it("counts charges up to the close, less what came in since, and leaves later charges for the next one", () => {
        const cells = [
            cell("2026-10-03", 700, false),
            cell("2026-10-25", 280.18, false),
            cell("2026-10-28", 214.75, false),
            cell("2026-11-01", 300, true),
        ];
        expect(statementBalance(CARD, cells, NO_RATES, closedOn, 0)).toBe(680.18);
    });

    it("asks for nothing when the card was in your favor at the close", () => {
        const cells = [cell("2026-10-15", 91.58, false), cell("2026-10-27", 430, true)];
        expect(statementBalance({ ...CARD, initialBalance: 500 }, cells, NO_RATES, closedOn, 0)).toBe(0);
    });

    it("leaves out cuotas the bank bills on later statements", () => {
        const cells = [cell("2026-10-15", 1099, false)];
        expect(statementBalance(CARD, cells, NO_RATES, closedOn, 1007.42)).toBe(91.58);
    });
});

describe("cuotas billed after this statement", () => {
    const cycle = statementCycle({ paymentDay: 10, statementDay: 25 }, at(2026, 11, 2));

    it("sums what is left of cuotas due after the payment day, for orders bought by the close", () => {
        const plans = [
            {
                accountId: "visa",
                currency: "USD",
                purchasedOn: day(2026, 10, 15),
                rows: [
                    { dueDate: new Date(2026, 10, 10, 12), remaining: 91.58 },
                    { dueDate: day(2026, 12, 10), remaining: 91.58 },
                    { dueDate: day(2027, 1, 10), remaining: 50 },
                ],
            },
            {
                accountId: "visa",
                currency: "USD",
                purchasedOn: day(2026, 10, 30),
                rows: [{ dueDate: day(2026, 12, 10), remaining: 40 }],
            },
            {
                accountId: "visa",
                currency: "USD",
                purchasedOn: null,
                rows: [{ dueDate: day(2026, 12, 10), remaining: 40 }],
            },
        ];
        expect(notYetBilled(plans, { accountId: "visa", currency: "USD", cycle })).toBeCloseTo(141.58);
    });
});
