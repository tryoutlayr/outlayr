import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE, namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { rowFigure } from "@/components/transaction-row";

import type { DuePayment } from "./due-payments";
import type { TransactionWithCategory } from "./transactions";
import type { UpcomingEntry } from "./upcoming-merge";
import { entriesByDay, isToPay, laterEntries, leadingTotal, upcomingMonth, valueEntries } from "./upcoming-month";

const at = (year: number, month: number, day: number, hour = 0): Date => new Date(year, month - 1, day, hour);

const calendar = zonedCalendar(DEVICE_ZONE);

function dayOf(date: Date): number {
    return calendar.parts(date.getTime()).date;
}

function idOf(entry: UpcomingEntry): string {
    return entry.kind === "transaction" ? entry.transaction.id : entry.id;
}

function transaction(
    overrides: Partial<TransactionWithCategory> & { date: Date; id: string }
): TransactionWithCategory {
    return {
        amount: 9.99,
        amountUsd: 9.99,
        categoryColor: null,
        categoryEmoji: null,
        categoryIcon: null,
        categoryId: null,
        categoryName: null,
        createdBy: null,
        currency: "USD",
        customColor: null,
        day: at(overrides.date.getFullYear(), overrides.date.getMonth() + 1, overrides.date.getDate()),
        emoji: null,
        exchangeRate: null,
        exchangeRateType: null,
        feeForId: null,
        icon: null,
        imageColor: null,
        imageUri: null,
        income: false,
        lent: 0,
        installmentId: null,
        note: "Netflix",
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.none,
        transferId: null,
        uncleared: false,
        unreviewed: false,
        unsent: false,
        ...overrides,
    };
}

function cuotaDue(id: string, dueOn: Date, purchaseId: string, amount = 40): DuePayment {
    return {
        accountId: "visa",
        amount,
        count: 2,
        currency: "USD",
        date: dueOn,
        dueOn,
        id,
        income: false,
        index: 1,
        installmentId: `installment-${id}`,
        billedIn: null,
        kind: "cuota",
        name: "Shoes",
        overdue: false,
        planId: "plan",
        purchase: {
            amount: 80,
            categoryId: null,
            currency: "USD",
            date: at(2026, 12, 1),
            id: purchaseId,
            note: "Shoes",
        },
    };
}

function debtDue(id: string, dueOn: Date, amount = 100): DuePayment {
    return {
        accountId: "loan",
        amount,
        currency: "USD",
        date: dueOn,
        dueOn,
        goalId: `goal-${id}`,
        id,
        income: false,
        kind: "debt",
        name: "Loan",
        person: false,
    };
}

const empty = { dues: [], paid: [], currency: "USD", rates: buildRateTable([]) } as const;

describe("upcomingMonth", () => {
    it("brings a monthly 31st anchor back in March after February clamps it", () => {
        const row = transaction({
            date: at(2026, 1, 31),
            id: "rent",
            recurringAnchorDay: 31,
            recurringType: RECURRING_TYPE.monthly,
        });
        const now = at(2026, 2, 1, 12);
        const february = upcomingMonth({ ...empty, transactions: [row], now, offset: 0 });
        const march = upcomingMonth({ ...empty, transactions: [row], now, offset: 1 });

        expect(february.entries.map((entry) => dayOf(entry.date))).toStrictEqual([28]);
        expect(march.entries.map((entry) => dayOf(entry.date))).toStrictEqual([31]);
        const [first] = february.entries;
        expect(first?.kind).toBe("transaction");
        if (first?.kind === "transaction") {
            expect(first.transaction).toBe(row);
        }
    });

    it("leaves an ended schedule out", () => {
        const ended = transaction({
            date: at(2026, 10, 23, 9),
            id: "ended",
            recurringEndDate: at(2026, 10, 28),
            recurringType: RECURRING_TYPE.monthly,
        });
        const live = transaction({ date: at(2026, 11, 20), id: "live" });
        const result = upcomingMonth({
            ...empty,
            transactions: [ended, live],
            now: at(2026, 11, 2),
            offset: 0,
        });

        expect(result.entries.map(idOf)).toStrictEqual(["live"]);
        expect(laterEntries({ transactions: [ended, live], dues: [], now: at(2026, 11, 2) })).toStrictEqual([]);
    });

    it("repeats a weekly charge with an id per occurrence", () => {
        const row = transaction({ date: at(2026, 11, 3), id: "gym", recurringType: RECURRING_TYPE.weekly });
        const result = upcomingMonth({
            ...empty,
            transactions: [row],
            now: at(2026, 12, 1, 12),
            offset: 0,
        });

        expect(result.entries.map((entry) => calendar.dayKey(entry.date.getTime()))).toStrictEqual([
            "2026-12-01",
            "2026-12-08",
            "2026-12-15",
            "2026-12-22",
            "2026-12-29",
        ]);
        expect(new Set(result.entries.map((entry) => entry.id)).size).toBe(5);
        expect(result.entries.every((entry) => entry.kind === "transaction" && entry.transaction === row)).toBe(true);
    });

    it("keeps an overdue cuota in the current month only", () => {
        const overdue = { ...cuotaDue("cuota:old", at(2026, 11, 20), "shoes"), overdue: true };
        const now = at(2026, 12, 15, 12);
        const current = upcomingMonth({ ...empty, transactions: [], dues: [overdue], now, offset: 0 });
        const next = upcomingMonth({ ...empty, transactions: [], dues: [overdue], now, offset: 1 });

        expect(current.entries.map((entry) => entry.id)).toStrictEqual(["cuota:old"]);
        expect(next.entries).toStrictEqual([]);
        expect(next.totals).toStrictEqual([{ amount: 0, currencyCode: "USD", transactionCount: 0 }]);
    });

    it("counts the month's expenses and dues once, without income or transfers", () => {
        const transactions = [
            transaction({ amount: 20, date: at(2026, 12, 18), id: "coffee" }),
            transaction({ amount: 60, date: at(2026, 12, 19), id: "salary", income: true }),
            transaction({ amount: 300, date: at(2026, 12, 21), id: "transfer", transferId: "transfer" }),
            transaction({ amount: 50, date: at(2027, 1, 2), id: "next-month" }),
            transaction({ amount: 80, date: at(2026, 12, 20), id: "shoes" }),
        ];
        const dues = [cuotaDue("cuota:shoes", at(2026, 12, 25), "shoes"), debtDue("debt:loan", at(2026, 12, 20), 100)];
        const now = at(2026, 12, 15, 12);
        const result = upcomingMonth({ ...empty, transactions, dues, now, offset: 0 });

        expect(result.totals).toStrictEqual([{ amount: -160, currencyCode: "USD", transactionCount: 3 }]);
    });

    it("does not list a charge posted today as both paid and due", () => {
        const posted = transaction({ date: at(2026, 12, 25, 9), id: "posted" });
        const result = upcomingMonth({
            ...empty,
            transactions: [posted],
            paid: [posted],
            now: at(2026, 12, 25, 12),
            offset: 0,
        });

        expect(result.entries.map(idOf)).toContain("posted");
        expect(result.paid).toStrictEqual([]);
    });

    it("uses the named zone's day and month where the UTC day differs", () => {
        const madrid = namedZone("Europe/Madrid");
        if (!madrid) {
            throw new Error("missing Madrid zone");
        }
        const charge = transaction({ date: new Date("2026-12-31T23:30:00Z"), id: "new-year" });
        const now = new Date("2026-12-15T12:00:00Z");
        const input = { ...empty, transactions: [charge], now, zone: madrid };
        const december = upcomingMonth({ ...input, offset: 0 });
        const january = upcomingMonth({ ...input, offset: 1 });

        expect(december.entries).toStrictEqual([]);
        expect(january.entries.map(idOf)).toStrictEqual(["new-year"]);
        expect([...entriesByDay(january, madrid).keys()]).toStrictEqual(["2027-01-01"]);
    });
});

describe("laterEntries", () => {
    it("keeps a yearly charge that lands after the month after next", () => {
        const yearly = transaction({
            date: at(2026, 3, 10),
            id: "insurance",
            recurringType: RECURRING_TYPE.yearly,
        });
        const near = transaction({ date: at(2027, 1, 10), id: "near" });

        expect(laterEntries({ transactions: [yearly, near], dues: [], now: at(2026, 12, 15) }).map(idOf)).toStrictEqual(
            ["insurance"]
        );
    });

    it("keeps only the next cuota of a plan", () => {
        const dues = [cuotaDue("mar", at(2027, 3, 5), "shoes"), cuotaDue("apr", at(2027, 4, 5), "shoes")];

        expect(laterEntries({ transactions: [], dues, now: at(2026, 12, 15) }).map(idOf)).toStrictEqual(["mar"]);
    });
});

describe("valueEntries", () => {
    it("rounds a repeated charge with the day it lands on, so every month adds up to its total", () => {
        const rates = buildRateTable([{ date: "2026-01-01", quote: "EUR", rate: 0.5 }]);
        const row = (id: string, recurringType: number) =>
            transaction({ amount: 10.03, amountUsd: 10.03, date: at(2026, 12, 20, 12), id, recurringType });
        const transactions = [row("a", RECURRING_TYPE.none), row("b", RECURRING_TYPE.monthly)];

        for (const offset of [0, 1]) {
            const month = upcomingMonth({
                ...empty,
                currency: "EUR",
                now: at(2026, 12, 15),
                offset,
                rates,
                transactions,
            });
            const values = valueEntries(month.entries, "EUR", rates).map((entry) =>
                entry.kind === "transaction" && "valued" in entry.transaction ? Number(entry.transaction.valued) : 0
            );
            const sum = values.reduce((total, value) => total + Math.abs(value), 0);

            expect(values).toHaveLength(2 - offset);
            expect(sum).toBeCloseTo(Math.abs(month.totals[0]?.amount ?? 0), 5);
        }
    });
});

describe("the total over the list to pay", () => {
    it("adds up to the rows under it, currency by currency", () => {
        const rates = buildRateTable([{ date: "2026-01-01", quote: "EUR", rate: 0.504 }]);
        const day = at(2026, 12, 20, 12);
        const transactions = [
            // Sorts first, so rounding shared with it would shift every charge after it.
            transaction({ amount: 1, amountUsd: 1, date: day, id: "0-moved", transferId: "0-moved" }),
            transaction({ amount: 1, amountUsd: 1, date: day, id: "1-coffee" }),
            transaction({ amount: 10, amountUsd: 2, currency: null, date: day, id: "2-legacy" }),
            transaction({ amount: 10.03, amountUsd: 10.03, date: day, id: "a" }),
            transaction({ amount: 7.02, amountUsd: 7.02, date: day, id: "b" }),
            transaction({ amount: 0.51, amountUsd: 0.51, date: day, feeForId: "a", id: "a-fee" }),
            transaction({ amount: 900, amountUsd: 900, date: day, id: "salary", income: true }),
            transaction({ amount: 300, amountUsd: 300, date: day, id: "moved", transferId: "moved" }),
            transaction({ amount: 2, amountUsd: 2, date: day, id: "moved-fee", transferId: "moved" }),
        ];
        const month = upcomingMonth({
            ...empty,
            currency: "EUR",
            dues: [debtDue("debt:loan", day), cuotaDue("cuota:shoes", day, "shoes")],
            now: at(2026, 12, 15),
            offset: 0,
            rates,
            transactions,
        });
        const sums = new Map<string, number>();
        const add = (code: string, amount: number) => sums.set(code, (sums.get(code) ?? 0) + amount);
        for (const entry of valueEntries(month.entries, "EUR", rates).filter(isToPay)) {
            if (entry.kind === "due") {
                add(entry.due.currency, entry.due.amount);
            } else {
                const figure = rowFigure(entry.transaction, "EUR", false);
                add(figure.currency, figure.total);
            }
        }
        for (const total of month.totals) {
            expect(sums.get(total.currencyCode)).toBeCloseTo(Math.abs(total.amount), 5);
        }
        expect(sums.size).toBe(month.totals.length);
    });

    it("leads with the profile's currency when most payments are in another", () => {
        const bucket = (currencyCode: string, transactionCount: number) => ({
            amount: -10,
            currencyCode,
            transactionCount,
        });

        expect(leadingTotal([bucket("VES", 5), bucket("USD", 1)], "USD").lead.currencyCode).toBe("USD");
        expect(leadingTotal([bucket("VES", 5)], "USD").lead.currencyCode).toBe("VES");
    });
});
