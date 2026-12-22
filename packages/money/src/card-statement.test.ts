import { describe, expect, it } from "vite-plus/test";

import { cardStatement, statementCycle } from "./card-statement";

describe("statement cycle", () => {
    it("closes this month once the statement day has passed", () => {
        expect(statementCycle(25, 20, "2026-11-08")).toStrictEqual({
            closedOn: "2026-10-25",
            dueOn: "2026-11-20",
            nextCloseOn: "2026-11-25",
        });
        expect(statementCycle(5, 25, "2026-11-08")).toStrictEqual({
            closedOn: "2026-11-05",
            dueOn: "2026-11-25",
            nextCloseOn: "2026-12-05",
        });
    });

    it("clamps day 31 to short months and crosses the year", () => {
        expect(statementCycle(31, 31, "2026-03-01")).toStrictEqual({
            closedOn: "2026-02-28",
            dueOn: "2026-03-31",
            nextCloseOn: "2026-03-31",
        });
        expect(statementCycle(10, 5, "2026-01-08")).toStrictEqual({
            closedOn: "2025-12-10",
            dueOn: "2026-01-05",
            nextCloseOn: "2026-01-10",
        });
    });
});

describe("card statement", () => {
    const card = {
        currency: "USD",
        openedDay: "2026-01-01",
        paymentDay: 20,
        statementDay: 25,
    };

    it("asks for the debt at the close less payments since", () => {
        const flows = [
            { day: "2026-10-03", value: -1440.3 },
            { day: "2026-10-26", value: 300 },
            { day: "2026-11-02", value: -82.45 },
        ];
        expect(cardStatement(card, { flows, start: -200 }, "2026-11-08", [])).toMatchObject({
            due: 1340.3,
            overdue: false,
            since: 82.45,
        });
    });

    it("never asks for less than zero and turns overdue after the due day", () => {
        expect(
            cardStatement(card, { flows: [{ day: "2026-10-28", value: 900 }], start: -200 }, "2026-11-08", [])?.due
        ).toBe(0);
        expect(cardStatement(card, { flows: [], start: -200 }, "2026-11-21", [])).toMatchObject({
            due: 200,
            overdue: true,
        });
    });

    it("leaves out installments billed after the due day, unless bought after the close", () => {
        const later = { day: "2026-12-14", remaining: 150, sequence: 2 };
        const billed = { day: "2026-11-14", remaining: 50, sequence: 1 };
        const rows = [billed, later];
        const flows = [{ day: "2026-10-03", value: -600 }];
        expect(
            cardStatement(card, { flows, start: -200 }, "2026-11-08", [{ purchaseDay: "2026-10-03", rows }])?.due
        ).toBe(650);
        expect(
            cardStatement(card, { flows, start: -200 }, "2026-11-08", [{ purchaseDay: "2026-10-30", rows }])?.due
        ).toBe(800);
        expect(cardStatement(card, { flows, start: -200 }, "2026-11-08", [{ purchaseDay: null, rows }])?.due).toBe(800);
    });

    it("shows no amount when the card is newer than the close", () => {
        expect(
            cardStatement({ ...card, openedDay: "2026-11-01" }, { flows: [], start: -200 }, "2026-11-08", [])?.due
        ).toBeNull();
    });
});
