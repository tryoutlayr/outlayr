import type { Seed } from "@outlayr/backend/confect/lib/recurringBook";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import type { HistoryEntry, MonthEvent, RecurringModel, Schedule } from "../../../lib/recurring";
import { eventFigure, heldSince, weekSpending } from "./model";

const seed: Seed = {
    accountId: null,
    amount: 15,
    amountUsd: 15,
    categoryId: null,
    currency: "EUR",
    customColor: null,
    date: Date.parse("2026-01-20T12:00:00Z"),
    day: Date.parse("2026-01-20T12:00:00Z"),
    details: null,
    emoji: null,
    exchangeRate: null,
    exchangeRateType: null,
    icon: null,
    imageColor: null,
    imageKey: null,
    income: false,
    localId: "sub",
    month: 0,
    note: "Streaming",
    onceRecurring: true,
    recurringAnchorDay: 20,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: RECURRING_TYPE.monthly,
};

const schedule: Schedule = {
    carrier: null,
    chain: {
        anchor: 20,
        endDay: null,
        every: 1,
        start: seed.date,
        type: RECURRING_TYPE.monthly,
    },
    due: [],
    id: "sub",
    key: "sub",
    name: "Streaming",
    next: null,
    pause: null,
    perMonth: 15,
    seed,
    startDay: "2026-01-20",
    state: "active",
    unvalued: false,
    worth: 15,
};

const event = (day: string, kind: MonthEvent["kind"], worth: number): MonthEvent => ({
    day,
    kind,
    schedule,
    worth,
});

const entry = (id: string, day: string): HistoryEntry => ({
    accountId: null,
    amount: 65,
    at: Date.parse(`${day}T12:00:00Z`),
    categoryId: null,
    currency: "USD",
    day,
    id,
    worth: 65,
});

describe("eventFigure", () => {
    it("shows a logged charge at its historical ledger worth, not the seed's current price", () => {
        expect(eventFigure(event("2026-01-31", "logged", 10))).toStrictEqual({ amount: 10, currency: "ledger" });
    });
});

describe("weekSpending", () => {
    it("clips the first week of a month to charges inside that month", () => {
        // Jan 31 belongs to February's first grid week, but not to February's spending.
        const events = [event("2026-01-31", "planned", 100), event("2026-02-03", "planned", 20)];
        expect(weekSpending(events, "2026-02", "2026-01-31", "2026-02-06")).toBe(20);
    });
});

describe("heldSince", () => {
    it("ends a stopped schedule on its latest logged charge, not its oldest", () => {
        const stopped: Schedule = { ...schedule, state: "stopped" };
        const history = new Map([
            [
                stopped.id,
                [
                    entry("jun", "2026-06-20"),
                    entry("may", "2026-05-20"),
                    entry("apr", "2026-04-20"),
                    entry("mar", "2026-03-20"),
                    entry("feb", "2026-02-20"),
                    entry("jan", "2026-01-20"),
                ],
            ],
        ]);
        const model: RecurringModel = { candidates: [], history, schedules: [stopped] };
        expect(heldSince(model, stopped)).toBe("2026-06-20");
    });
});
