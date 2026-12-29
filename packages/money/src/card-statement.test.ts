import { describe, expect, it } from "vite-plus/test";

import { cardStatement, statementCycle } from "./card-statement";

describe("statement cycle", () => {
    it("closes this month once the statement day has passed", () => {
        expect(statementCycle(25, 20, "2026-11-08")).toStrictEqual({
            closedOn: "2026-10-25",
            dueOn: "2026-11-20",
            nextCloseOn: "2026-11-25",
            scheduledDueOn: "2026-11-20",
        });
        expect(statementCycle(5, 25, "2026-11-08")).toStrictEqual({
            closedOn: "2026-11-05",
            dueOn: "2026-11-25",
            nextCloseOn: "2026-12-05",
            scheduledDueOn: "2026-11-25",
        });
    });

    it("clamps day 31 to short months and crosses the year", () => {
        expect(statementCycle(31, 31, "2026-03-01")).toStrictEqual({
            closedOn: "2026-02-28",
            dueOn: "2026-03-31",
            nextCloseOn: "2026-03-31",
            scheduledDueOn: "2026-03-31",
        });
        expect(statementCycle(10, 5, "2026-01-08")).toStrictEqual({
            closedOn: "2025-12-10",
            dueOn: "2026-01-05",
            nextCloseOn: "2026-01-10",
            scheduledDueOn: "2026-01-05",
        });
    });

    it("moves one statement to the bank's due day and goes back to the payment day at the next close", () => {
        const dueOn = (today: string) => statementCycle(5, 23, today, "2026-12-28").dueOn;
        expect(dueOn("2026-12-05")).toBe("2026-11-23");
        expect(dueOn("2026-12-06")).toBe("2026-12-28");
        expect(dueOn("2027-01-05")).toBe("2026-12-28");
        expect(dueOn("2027-01-06")).toBe("2027-01-23");
    });

    it("takes the bank's day up to the next close, clamped to a short month, and no further", () => {
        const dueOn = (exact: string) => statementCycle(31, 20, "2027-02-10", exact).dueOn;
        expect(dueOn("2027-01-31")).toBe("2027-02-20");
        expect(dueOn("2027-02-28")).toBe("2027-02-28");
        expect(dueOn("2027-03-01")).toBe("2027-02-20");
    });
});

describe("card statement", () => {
    const card = {
        currency: "USD",
        openedDay: "2026-01-01",
        paymentDay: 20,
        statementDay: 25,
        statementDueOn: null,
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

    it("is not overdue before the bank's own due day, and still bills the same installments", () => {
        const plans = [
            {
                purchaseDay: "2026-10-03",
                rows: [
                    { day: "2026-11-20", remaining: 50 },
                    { day: "2026-11-24", remaining: 150 },
                ],
            },
        ];
        const on = (today: string, statementDueOn: string) =>
            cardStatement({ ...card, statementDueOn }, { flows: [], start: -200 }, today, plans);
        expect(on("2026-11-24", "2026-11-24")).toMatchObject({ due: 50, overdue: false });
        expect(on("2026-11-25", "2026-11-24")).toMatchObject({ due: 50, overdue: true });
        expect(on("2026-11-17", "2026-11-16")).toMatchObject({ due: 50, overdue: true });
    });

    it("shows no amount when the card is newer than the close", () => {
        expect(
            cardStatement({ ...card, openedDay: "2026-11-01" }, { flows: [], start: -200 }, "2026-11-08", [])?.due
        ).toBeNull();
    });
});
