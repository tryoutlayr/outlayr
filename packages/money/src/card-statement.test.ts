import { describe, expect, it } from "vite-plus/test";

import { cardStatement, statementCycle } from "./card-statement";

describe("statement cycle", () => {
    it("closes this month once the statement day has passed", () => {
        expect(statementCycle(25, 20, "2026-11-08")).toStrictEqual({
            closedOn: "2026-10-25",
            dueOn: "2026-11-20",
            latestDueOn: "2026-12-19",
            nextCloseOn: "2026-11-25",
            scheduledDueOn: "2026-11-20",
        });
        expect(statementCycle(5, 25, "2026-11-08")).toStrictEqual({
            closedOn: "2026-11-05",
            dueOn: "2026-11-25",
            latestDueOn: "2026-12-24",
            nextCloseOn: "2026-12-05",
            scheduledDueOn: "2026-11-25",
        });
    });

    it("clamps day 31 to short months and crosses the year", () => {
        expect(statementCycle(31, 31, "2026-03-01")).toStrictEqual({
            closedOn: "2026-02-28",
            dueOn: "2026-03-31",
            latestDueOn: "2026-04-29",
            nextCloseOn: "2026-03-31",
            scheduledDueOn: "2026-03-31",
        });
        expect(statementCycle(10, 5, "2026-01-08")).toStrictEqual({
            closedOn: "2025-12-10",
            dueOn: "2026-01-05",
            latestDueOn: "2026-02-04",
            nextCloseOn: "2026-01-10",
            scheduledDueOn: "2026-01-05",
        });
    });

    it("moves one statement to the bank's due day and leaves the next one on the payment day", () => {
        const on = (today: string) => {
            const { closedOn, dueOn } = statementCycle(5, 23, today, "2026-12-05/2026-12-28");
            return [closedOn, dueOn];
        };
        expect(on("2026-12-05")).toStrictEqual(["2026-11-05", "2026-11-23"]);
        expect(on("2026-12-06")).toStrictEqual(["2026-12-05", "2026-12-28"]);
        expect(on("2027-01-05")).toStrictEqual(["2026-12-05", "2026-12-28"]);
        expect(on("2027-01-06")).toStrictEqual(["2027-01-05", "2027-01-23"]);
    });

    it("keeps a statement past the next close until the bank's due day", () => {
        const on = (today: string) => statementCycle(25, 23, today, "2026-11-25/2026-12-28");
        expect(on("2026-12-28")).toMatchObject({ closedOn: "2026-11-25", dueOn: "2026-12-28" });
        expect(on("2026-12-29")).toMatchObject({ closedOn: "2026-12-25", dueOn: "2027-01-23" });
    });

    it("ignores a day for another close, past the next payment or not on the calendar", () => {
        const dueOn = (moved: string) => statementCycle(31, 20, "2027-02-10", moved).dueOn;
        expect(dueOn("2027-01-31/2027-03-19")).toBe("2027-03-19");
        for (const moved of [
            "2027-01-28/2027-02-24",
            "2027-01-31/2027-01-31",
            "2027-01-31/2027-02-30",
            "2027-01-31/2027-13-01",
            "2027-01-31/2027-03-20",
            "2027-02-24",
        ]) {
            expect(dueOn(moved)).toBe("2027-02-20");
        }
    });
});

describe("card statement", () => {
    const card = {
        currency: "USD",
        openedDay: "2026-01-01",
        paymentDay: 20,
        statementDay: 25,
        statementDue: null,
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
        const on = (today: string, dueOn: string) =>
            cardStatement({ ...card, statementDue: `2026-10-25/${dueOn}` }, { flows: [], start: -200 }, today, plans);
        expect(on("2026-11-24", "2026-11-24")).toMatchObject({ due: 50, overdue: false });
        expect(on("2026-11-25", "2026-11-24")).toMatchObject({ due: 50, overdue: true });
        expect(on("2026-11-17", "2026-11-16")).toMatchObject({ due: 50, overdue: true });
    });

    it("holds an unpaid statement past the next close, and moves on once it is paid", () => {
        const held = { ...card, statementDue: "2026-10-25/2026-11-28" };
        const bought = { day: "2026-11-10", value: -400 };
        expect(cardStatement(held, { flows: [bought], start: -200 }, "2026-11-27", [])).toMatchObject({
            cycle: { closedOn: "2026-10-25", dueOn: "2026-11-28" },
            due: 200,
        });
        const paid = { day: "2026-11-26", value: 200 };
        expect(cardStatement(held, { flows: [bought, paid], start: -200 }, "2026-11-27", [])).toMatchObject({
            cycle: { closedOn: "2026-11-25", dueOn: "2026-12-20" },
            due: 400,
        });
    });

    it("never lets a moved day hide the next statement past its own payment day", () => {
        const latest = (today: string) => statementCycle(30, 31, today).latestDueOn;
        expect(latest("2027-03-15")).toBe("2027-03-31");
        expect(latest("2027-03-31")).toBe("2027-05-30");
    });

    it("shows no amount when the card is newer than the close", () => {
        expect(
            cardStatement({ ...card, openedDay: "2026-11-01" }, { flows: [], start: -200 }, "2026-11-08", [])?.due
        ).toBeNull();
    });
});
