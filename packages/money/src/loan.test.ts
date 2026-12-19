import { describe, expect, it, test } from "vite-plus/test";

import { paymentToFinish } from "./debt-interest";
import { loanDueDate, loanStanding, scheduledLoanBalance, splitLoanPayment, suggestedLoanPayment } from "./loan";
import type { LoanTerms } from "./loan";
import { namedZone, zonedCalendar } from "./zoned-calendar";

function calendarFor(zone: string) {
    const named = namedZone(zone);
    expect.assert(named);
    return zonedCalendar(named);
}

const utc = calendarFor("UTC");

const terms = (overrides: Partial<LoanTerms> = {}): LoanTerms => ({
    annualRate: 0.12,
    firstDue: new Date("2026-01-31T12:00:00Z"),
    payment: 320,
    paymentDay: 31,
    principal: 11_953.18,
    termMonths: 60,
    ...overrides,
});

describe("loanDueDate", () => {
    it("clamps the payment day to short months without dragging later months", () => {
        const base = terms({ firstDue: new Date("2026-01-31T12:00:00Z") });
        expect(loanDueDate(base, 1, utc).toISOString()).toBe("2026-01-31T00:00:00.000Z");
        expect(loanDueDate(base, 2, utc).toISOString()).toBe("2026-02-28T00:00:00.000Z");
        expect(loanDueDate(base, 3, utc).toISOString()).toBe("2026-03-31T00:00:00.000Z");
        expect(loanDueDate(base, 14, utc).toISOString()).toBe("2027-02-28T00:00:00.000Z");
        const leap = terms({ firstDue: new Date("2028-01-31T12:00:00Z") });
        expect(loanDueDate(leap, 2, utc).toISOString()).toBe("2028-02-29T00:00:00.000Z");
    });

    it("takes the month from the ledger zone, not UTC", () => {
        const caracas = calendarFor("America/Caracas");
        const base = terms({ firstDue: new Date("2026-02-01T02:00:00Z"), paymentDay: 31 });
        expect(loanDueDate(base, 1, caracas).toISOString()).toBe("2026-01-31T04:00:00.000Z");
        expect(loanDueDate(base, 2, caracas).toISOString()).toBe("2026-02-28T04:00:00.000Z");
    });
});

describe("splitLoanPayment", () => {
    it("splits the live balance at a twelfth of the annual rate", () => {
        expect(splitLoanPayment(11_953.18, 0.12, 320, 2)).toStrictEqual({ interest: 119.53, principal: 200.47 });
    });

    it("charges no interest when the rate is missing or zero", () => {
        expect(splitLoanPayment(1000, null, 320, 2)).toStrictEqual({ interest: 0, principal: 320 });
        expect(splitLoanPayment(1000, 0, 320, 2)).toStrictEqual({ interest: 0, principal: 320 });
    });

    it("treats a payment at or below the interest as all interest", () => {
        expect(splitLoanPayment(1000, 0.12, 8, 2)).toStrictEqual({ interest: 8, principal: 0 });
        expect(splitLoanPayment(1000, 0.12, 10, 2)).toStrictEqual({ interest: 10, principal: 0 });
    });

    it("never takes more principal than is still owed", () => {
        expect(splitLoanPayment(50, 0, 100, 2)).toStrictEqual({ interest: 0, principal: 50 });
        expect(splitLoanPayment(50, 0.12, 100, 2)).toStrictEqual({ interest: 0.5, principal: 50 });
    });
});

test("suggests the same payoff payment as debt-interest", () => {
    expect(suggestedLoanPayment(4800, 0.18, 7, 2)).toBe(paymentToFinish(4800, 0.18, 7, 2));
    expect(suggestedLoanPayment(4800, 0.18, 7, 2)).toBe(727.47);
});

describe("scheduledLoanBalance", () => {
    it("amortizes with the payment and interest on the running balance", () => {
        const base = terms({ annualRate: 0.12, payment: 100, principal: 1000, termMonths: 12 });
        expect(scheduledLoanBalance(base, 0, 2)).toBe(1000);
        expect(scheduledLoanBalance(base, 2, 2)).toBe(819.1);
        expect(scheduledLoanBalance(base, 3, 2)).toBe(727.29);
        expect(scheduledLoanBalance(terms({ annualRate: null, payment: 300, principal: 1000 }), 4, 2)).toBe(0);
    });
});

describe("loanStanding", () => {
    const firstDue = new Date("2026-01-31T12:00:00Z");
    const trackedSince = new Date("2026-01-01T12:00:00Z");
    const today = new Date("2026-02-10T12:00:00Z");
    const base = terms({ firstDue, termMonths: 3, paymentDay: 31 });

    it("splits the next installment from the live owed balance", () => {
        const standing = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 11_953.18,
            payments: [],
            terms: base,
            today,
            trackedSince,
        });
        expect(standing).toMatchObject({
            paidCount: 0,
            paidOff: false,
            next: { amount: 320, interest: 119.53, number: 1, principal: 200.47 },
        });
        expect(standing.next?.due.toISOString()).toBe("2026-01-31T00:00:00.000Z");
        expect(standing.lastDue.toISOString()).toBe("2026-03-31T00:00:00.000Z");
        expect(standing.installments.map((row) => row.status)).toStrictEqual(["next", "upcoming", "upcoming"]);
    });

    it("counts implied payments only for due days strictly before the tracked day", () => {
        const onDueDay = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 800,
            payments: [],
            terms: terms({ firstDue: new Date("2026-01-15T12:00:00Z"), paymentDay: 15, termMonths: 3 }),
            today,
            trackedSince: new Date("2026-02-15T12:00:00Z"),
        });
        expect(onDueDay.paidCount).toBe(1);
        expect(onDueDay.installments.map((row) => [row.status, row.paymentId])).toStrictEqual([
            ["paid", null],
            ["next", null],
            ["upcoming", null],
        ]);
        const afterDueDay = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 800,
            payments: [],
            terms: terms({ firstDue: new Date("2026-01-15T12:00:00Z"), paymentDay: 15, termMonths: 3 }),
            today,
            trackedSince: new Date("2026-02-16T12:00:00Z"),
        });
        expect(afterDueDay.paidCount).toBe(2);
        expect(afterDueDay.installments.map((row) => row.status)).toStrictEqual(["paid", "paid", "next"]);
    });

    it("assigns live payments in date order after the implied ones", () => {
        const standing = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 400,
            payments: [
                { amount: 320, date: new Date("2026-03-02T12:00:00Z"), id: "later" },
                { amount: 320, date: new Date("2026-02-02T12:00:00Z"), id: "earlier" },
                { amount: 320, date: new Date("2025-12-01T12:00:00Z"), id: "before-tracking" },
            ],
            terms: base,
            today,
            trackedSince,
        });
        expect(standing.paidCount).toBe(2);
        expect(standing.installments.map((row) => [row.number, row.status, row.paymentId])).toStrictEqual([
            [1, "paid", "earlier"],
            [2, "paid", "later"],
            [3, "next", null],
        ]);
        expect(standing.next?.number).toBe(3);
    });

    it("makes the final payment no larger than what is owed plus its interest", () => {
        const standing = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 100,
            payments: [],
            terms: { ...base, annualRate: 0.12, payment: 320 },
            today,
            trackedSince,
        });
        expect(standing.next).toMatchObject({ amount: 101, interest: 1, principal: 100 });
        const zeroRate = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 100,
            payments: [],
            terms: { ...base, annualRate: null, payment: 320 },
            today,
            trackedSince,
        });
        expect(zeroRate.next).toMatchObject({ amount: 100, interest: 0, principal: 100 });
    });

    it("is paid off only when the balance is gone", () => {
        const settled = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 0,
            payments: [],
            terms: base,
            today,
            trackedSince,
        });
        expect(settled).toMatchObject({ paidCount: 0, paidOff: true, next: null });
        expect(settled.installments.every((row) => row.status === "upcoming")).toBeTruthy();
        const covered = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 100,
            payments: [
                { amount: 100, date: new Date("2026-02-02T12:00:00Z"), id: "a" },
                { amount: 100, date: new Date("2026-03-02T12:00:00Z"), id: "b" },
                { amount: 100, date: new Date("2026-04-02T12:00:00Z"), id: "c" },
            ],
            terms: base,
            today,
            trackedSince,
        });
        expect(covered).toMatchObject({
            paidCount: 3,
            paidOff: false,
            next: { amount: 101, interest: 1, number: 4, principal: 100 },
        });
    });

    it("clears a rounding residual on the final installment and stays owed when it is left", () => {
        const yearly = terms({ annualRate: 0.1, payment: 439.58, principal: 5000, termMonths: 12 });
        const payments = (count: number) =>
            Array.from({ length: count }, (_, index) => ({
                amount: 439.58,
                date: new Date(Date.UTC(2026, 1 + index, 2, 12)),
                id: `p${index}`,
            }));
        const beforeLast = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: scheduledLoanBalance(yearly, 11, 2),
            payments: payments(11),
            terms: yearly,
            today,
            trackedSince,
        });
        expect(beforeLast.paidCount).toBe(11);
        expect(beforeLast.paidOff).toBeFalsy();
        expect(beforeLast.next).toMatchObject({ amount: 439.59, interest: 3.63, number: 12, principal: 435.96 });

        const residual = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 0.01,
            payments: payments(12),
            terms: yearly,
            today,
            trackedSince,
        });
        expect(residual.paidCount).toBe(12);
        expect(residual.paidOff).toBeFalsy();
        expect(residual.next).toMatchObject({ amount: 0.01, interest: 0, number: 13, principal: 0.01 });

        const stillOwed = loanStanding({
            calendar: utc,
            decimals: 2,
            owed: 120,
            payments: payments(13),
            terms: yearly,
            today,
            trackedSince,
        });
        expect(stillOwed.next).toMatchObject({ amount: 121, number: 14 });
        expect(stillOwed.next?.due.getTime()).toBeGreaterThan(residual.next?.due.getTime() ?? Infinity);
    });
});
