import type { MonthEvent, RecurringModel, Schedule } from "../../../lib/recurring";

export const spent = (events: readonly MonthEvent[]) =>
    events.filter((event) => !event.schedule.seed.income).reduce((sum, event) => sum + event.worth, 0);

/** Week totals count only charges of the month on screen, not the neighbouring days the grid borrows. */
export const weekSpending = (events: readonly MonthEvent[], month: string, from: string, to: string) =>
    spent(events.filter((event) => event.day.startsWith(month) && event.day >= from && event.day <= to));

/** A logged charge keeps the ledger worth it happened at; planned and due ones follow the schedule's price. */
export const eventFigure = (event: MonthEvent): { amount: number; currency: "ledger" | "seed" } =>
    event.kind === "logged" && event.own === undefined
        ? { amount: event.worth, currency: "ledger" }
        : { amount: event.own ?? event.schedule.seed.amount, currency: "seed" };

/** When a chain went quiet: the day it was paused, or its last charge once it ran out. */
export const heldSince = (model: RecurringModel, schedule: Schedule) =>
    schedule.pause?.since ?? model.history.get(schedule.id)?.at(0)?.day ?? schedule.chain.endDay ?? schedule.startDay;
