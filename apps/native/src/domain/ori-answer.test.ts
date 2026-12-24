import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import type { PartsByEntry } from "@outlayr/money/split";
import { buildRateTable } from "@outlayr/money/valuation";
import { describe, expect, it } from "vite-plus/test";

import type { CategoryMeta, InsightsCalendar } from "./insights";
import type { OriNamedAccount, OriTransactionRow } from "./ori-answer";
import { buildMeasureAnswer } from "./ori-answer";

const at = (year: number, month: number, day: number, hour = 12): Date => new Date(year, month - 1, day, hour, 0, 0, 0);

const CALENDAR: InsightsCalendar = { firstDayOfMonth: 1, firstWeekday: 1 };

function meta(id: string, name: string, parentId: string | null = null, income = false): CategoryMeta {
    return { color: "#767676", emoji: null, icon: null, id, income, name, parentId };
}

const CATEGORIES = new Map<string, CategoryMeta>([
    ["food", meta("food", "Food")],
    ["groc", meta("groc", "Groceries", "food")],
    ["rent", meta("rent", "Rent")],
    ["health", meta("health", "Salúd")],
    ["salary", meta("salary", "Salary", null, true)],
]);

function tx(
    overrides: Partial<OriTransactionRow> & Pick<OriTransactionRow, "amount" | "date" | "id">
): OriTransactionRow {
    return {
        accountId: "bank",
        amountUsd: overrides.amount,
        categoryId: "food",
        currency: "USD",
        details: null,
        exchangeRate: null,
        exchangeRateType: null,
        income: false,
        note: "",
        ...overrides,
    };
}

function question(overrides: Partial<VoiceQuestion> = {}): VoiceQuestion {
    return {
        accountName: null,
        categoryName: null,
        matching: null,
        period: null,
        subject: "spent",
        ...overrides,
    };
}

function measure(options: {
    accounts?: readonly OriNamedAccount[];
    calendar?: InsightsCalendar;
    categories?: ReadonlyMap<string, CategoryMeta>;
    now: Date;
    parts?: PartsByEntry;
    question?: VoiceQuestion;
    transactions: readonly OriTransactionRow[];
}) {
    return buildMeasureAnswer("spent", {
        accounts: options.accounts ?? [{ id: "bank", name: "Bank" }],
        calendar: options.calendar ?? CALENDAR,
        categoriesById: options.categories ?? CATEGORIES,
        language: "en",
        now: options.now,
        parts: options.parts ?? new Map(),
        question: options.question ?? question(),
        transactions: options.transactions,
        valuation: { displayCurrency: "USD", rates: buildRateTable([]) },
    });
}

describe("buildMeasureAnswer calendar windows", () => {
    it("starts the week on the configured first weekday", () => {
        const result = measure({
            calendar: { firstDayOfMonth: 1, firstWeekday: 2 },
            now: at(2025, 7, 16),
            question: question({ period: { kind: "calendar", offset: 0, unit: "week" } }),
            transactions: [
                tx({ amount: 50, date: at(2025, 7, 13, 20), id: "sunday" }),
                tx({ amount: 20, date: at(2025, 7, 14, 10), id: "monday" }),
            ],
        });

        expect(result.total).toBe(20);
    });

    it("starts the month on the configured first day", () => {
        const result = measure({
            calendar: { firstDayOfMonth: 15, firstWeekday: 1 },
            now: at(2025, 7, 16),
            transactions: [
                tx({ amount: 30, date: at(2025, 7, 14, 10), id: "before" }),
                tx({ amount: 40, date: at(2025, 7, 15, 10), id: "on" }),
            ],
        });

        expect(result.total).toBe(40);
    });
});

describe("buildMeasureAnswer ranges and filters", () => {
    it("includes the last day of an inclusive range and excludes the next", () => {
        const result = measure({
            now: at(2025, 7, 15),
            question: question({ period: { from: "2025-07-01", kind: "range", to: "2025-07-10" } }),
            transactions: [
                tx({ amount: 12, date: at(2025, 7, 10, 22), id: "last-day" }),
                tx({ amount: 99, date: at(2025, 7, 11, 0), id: "next-day" }),
            ],
        });

        expect(result.total).toBe(12);
    });

    it("counts a split entry once in each of its categories", () => {
        const split = tx({ amount: 100, date: at(2025, 7, 5), id: "split" });
        const parts = new Map([
            [
                "split",
                [
                    { amount: 60, categoryId: "food" },
                    { amount: 40, categoryId: "groc" },
                ],
            ],
        ]);
        const parent = measure({
            now: at(2025, 7, 15),
            parts,
            question: question({ categoryName: "Food" }),
            transactions: [split],
        });
        const child = measure({
            now: at(2025, 7, 15),
            parts,
            question: question({ categoryName: "Groceries" }),
            transactions: [split],
        });

        expect(parent.total).toBe(100);
        expect(parent.entries).toBe(1);
        expect(parent.rows).toHaveLength(1);
        expect(child.total).toBe(40);
        expect(child.entries).toBe(1);
        expect(child.rows[0]).toMatchObject({ amount: 40, id: "split", kind: "entry" });
    });

    it("matches notes and local names without accents or case", () => {
        const result = measure({
            now: at(2025, 7, 15),
            question: question({ matching: "cafe" }),
            transactions: [
                tx({ amount: 15, date: at(2025, 7, 5), id: "accented", note: "Café Central" }),
                tx({ amount: 20, date: at(2025, 7, 6), id: "other", note: "Panadería" }),
            ],
        });
        const category = measure({
            now: at(2025, 7, 15),
            question: question({ categoryName: "salud" }),
            transactions: [
                tx({ amount: 30, categoryId: "health", date: at(2025, 7, 5), id: "clinic" }),
                tx({ amount: 70, categoryId: "rent", date: at(2025, 7, 6), id: "rent" }),
            ],
        });

        expect(result.total).toBe(15);
        expect(category.total).toBe(30);
    });

    it("never counts entries dated after now", () => {
        const result = measure({
            now: at(2025, 7, 15),
            transactions: [
                tx({ amount: 40, date: at(2025, 7, 15, 10), id: "past" }),
                tx({ amount: 99, date: at(2025, 7, 15, 18), id: "later-today" }),
                tx({ amount: 50, date: at(2025, 7, 16, 9), id: "tomorrow" }),
            ],
        });

        expect(result.total).toBe(40);
        expect(result.entries).toBe(1);
    });

    it("compares against the previous period under the same filter", () => {
        const result = measure({
            now: at(2025, 7, 15),
            question: question({ categoryName: "Food" }),
            transactions: [
                tx({ amount: 60, date: at(2025, 7, 2), id: "july-food" }),
                tx({ amount: 30, categoryId: "rent", date: at(2025, 7, 3), id: "july-rent" }),
                tx({ amount: 40, date: at(2025, 6, 2), id: "june-food" }),
                tx({ amount: 200, categoryId: "rent", date: at(2025, 6, 3), id: "june-rent" }),
            ],
        });

        expect(result.total).toBe(60);
        expect(result.previous?.total).toBe(40);
    });
});
