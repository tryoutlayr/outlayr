import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { namedZone } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import { projectRunway } from "./runway";
import type { RunwayTransactionInput } from "./runway";
import { buildRunwayChartGeometry, buildRunwayDays } from "./runway-chart";

function zoneNamed(name: string): LedgerZone {
    const zone = namedZone(name);
    if (zone === null) {
        throw new Error(`Missing zone ${name}`);
    }
    return zone;
}

const NEW_YORK = zoneNamed("America/New_York");
const NOW = new Date("2026-09-08T16:00:00Z");

function day(year: number, month: number, date: number): Date {
    return new Date(Date.UTC(year, month - 1, date, 12));
}

function transaction(
    overrides: Partial<RunwayTransactionInput> & { amount: number; date: Date; id: string; note: string }
): RunwayTransactionInput {
    return {
        accountId: "checking",
        amountUsd: overrides.amount,
        category: null,
        currency: "USD",
        income: false,
        recurringAnchorDay: null,
        recurringCoefficient: 1,
        recurringEndDate: null,
        recurringType: RECURRING_TYPE.none,
        ...overrides,
    };
}

function fixture() {
    const runway = projectRunway({
        accounts: [{ balance: 100, exact: true, id: "checking", kind: "asset", name: "Checking" }],
        currency: "USD",
        dues: [],
        goals: [],
        goalsOn: false,
        loans: [],
        now: NOW,
        overrides: {},
        rates: buildRateTable([]),
        transactions: [
            transaction({ amount: 726, date: day(2026, 9, 10), id: "rent", note: "Rent" }),
            transaction({ amount: 1000, date: day(2026, 9, 20), id: "payday", income: true, note: "Payday" }),
        ],
        transfers: [],
        zone: NEW_YORK,
    });
    const [month] = runway.months;
    if (month === undefined) {
        throw new Error("runway fixture has no months");
    }
    return { month, runway };
}

const labels = {
    axis: (date: Date, first: boolean) => (first ? `Sep ${date.getUTCDate()}` : `${date.getUTCDate()}`),
    grid: (value: number) => `$${Math.round(value)}`,
    low: (amount: number) => `$${Math.abs(amount)} low`,
    outflow: (row: { name: string }) => row.name,
    payday: (amount: number) => `+$${Math.round(amount)}`,
};

describe("runway chart geometry", () => {
    it("extends the domain below zero and keeps the zero rule labelled", () => {
        const { month } = fixture();
        const geometry = buildRunwayChartGeometry({
            fontScale: 1,
            labels,
            month,
            width: 320,
            zone: NEW_YORK,
        });

        expect(geometry.low.y).toBeGreaterThan(geometry.plot.zeroY);
        expect(geometry.grid.some((line) => line.value === 0 && line.label === "$0")).toBe(true);
        expect(geometry.labels.find((label) => label.id === "low")?.text).toBe("$626 low");
        expect(geometry.labels.find((label) => label.id === "outflow")?.text).toBe("Rent");
        expect(geometry.labels.find((label) => label.id === "payday")?.text).toBe("+$1000");
    });

    it("keeps day numbers from touching and labels inside the chart at large text", () => {
        const { month } = fixture();
        const width = 280;
        const geometry = buildRunwayChartGeometry({
            fontScale: 1.353,
            labels,
            month,
            width,
            zone: NEW_YORK,
        });

        const axis = [...geometry.axis].sort((a, b) => a.left - b.left);
        expect(axis[0]?.label).toBe("Sep 8");
        for (let index = 1; index < axis.length; index += 1) {
            const previous = axis[index - 1];
            const current = axis[index];
            if (previous === undefined || current === undefined) {
                continue;
            }
            expect(current.left).toBeGreaterThanOrEqual(previous.left + previous.width + 6);
            expect(current.left + current.width).toBeLessThanOrEqual(width);
        }
        for (const label of geometry.labels) {
            expect(label.left).toBeGreaterThanOrEqual(0);
            expect(label.top).toBeGreaterThanOrEqual(0);
            expect(label.left + label.width).toBeLessThanOrEqual(width);
            expect(label.top + label.height).toBeLessThanOrEqual(geometry.height);
        }
    });

    it("puts entries on their ledger day and names a reserve-only day blue", () => {
        const { month } = fixture();
        const days = buildRunwayDays(month, NEW_YORK);

        expect(days.find((entry) => entry.dayOfMonth === 10)?.dotKind).toBe("outflow");
        expect(days.find((entry) => entry.dayOfMonth === 20)?.dotKind).toBe("income");
        expect(days.find((entry) => entry.dayOfMonth === 9)?.dotKind).toBeNull();
    });

    it("keeps the low on its day in a month whose clocks change at midnight", () => {
        const zone = zoneNamed("America/Santiago");
        const [month] = projectRunway({
            accounts: [{ balance: 100, exact: true, id: "checking", kind: "asset", name: "Checking" }],
            currency: "USD",
            dues: [],
            goals: [],
            goalsOn: false,
            loans: [],
            now: day(2026, 9, 1),
            overrides: {},
            rates: buildRateTable([]),
            transactions: [transaction({ amount: 50, date: day(2026, 9, 12), id: "rent", note: "Rent" })],
            transfers: [],
            zone,
        }).months;
        if (month === undefined) {
            throw new Error("no months");
        }
        expect(buildRunwayChartGeometry({ fontScale: 1, labels, month, width: 320, zone }).low.dayIndex).toBe(11);
    });
});
