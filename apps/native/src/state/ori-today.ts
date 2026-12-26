import { successorRow } from "@outlayr/money/occurrence";
import { anchorDayOf, landingDate, RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { eq } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Meta } from "@/data/app-meta-core";
import { budgetsRepo } from "@/data/budgets-core";
import { cardFeeFor } from "@/data/card-fees-core";
import { ledgerZoneOf } from "@/data/ledger-zone";
import { handScheduleForward } from "@/data/recurrence-backfill";
import { getTransactionById, transactionsRepo } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { budgets, mainBudget } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { activeDismissals, canMoveBill } from "@/domain/ori-today";
import type { Dismissal, TodayChange } from "@/domain/ori-today";
import { syncSubscriptionReminders } from "@/lib/subscription-reminder-sync";

import { logged } from "./entry-save";
import { recordLedgerChange, undoLedgerChange } from "./ledger-change";
import type { RowChange } from "./ledger-change";
import { editEntry } from "./ori-plan";

export class TodayStale extends Schema.TaggedError<TodayStale>()("TodayStale", {}) {}
class TodayError extends Schema.TaggedError<TodayError>()("TodayError", { cause: Schema.Defect() }) {}

const changeBill = Effect.fn("OriToday.bill")(function* changeBill(
    db: Database,
    change: Exclude<TodayChange, { kind: "raise" }>,
    now: Date
) {
    const { bill } = change;
    const zone = yield* ledgerZoneOf(db);
    const { startOfDay, parts, at } = zonedCalendar(zone);
    const row = getTransactionById(db, bill.id);
    if (
        !row ||
        row.deletedAt !== null ||
        row.income ||
        row.transferId !== null ||
        row.feeForId !== null ||
        row.updatedAt.getTime() !== bill.updatedAt.getTime() ||
        row.recurringType !== bill.recurringType ||
        cardFeeFor(db, bill.id)?.updatedAt.getTime() !== bill.feeUpdatedAt?.getTime() ||
        landingDate(row, now, zone).getTime() !== bill.date.getTime() ||
        bill.date <= now
    ) {
        return yield* new TodayStale();
    }
    const pending = row.date > now;
    if (change.kind === "cancel") {
        if (row.recurringType === RECURRING_TYPE.none) {
            return yield* new TodayStale();
        }
        return yield* recordLedgerChange(
            db,
            Effect.gen(function* cancel() {
                yield* transactionsRepo.stopRecurring(db, row.id, now);
                if (pending) {
                    yield* transactionsRepo.remove(db, row.id, now);
                }
            })
        );
    }
    if (!canMoveBill(bill, change.payday, zone)) {
        return yield* new TodayStale();
    }
    let charge = row;
    if (!pending) {
        const next = successorRow(row, now, zone);
        if (!next || startOfDay(next.date).getTime() !== bill.date.getTime() || getTransactionById(db, next.id)) {
            return yield* new TodayStale();
        }
        // Materialize outside the journal. Undo must never tombstone a deterministic occurrence id.
        const { handed } = yield* handScheduleForward(db, row, now);
        const created = getTransactionById(db, next.id);
        if (!handed || !created) {
            return yield* new TodayStale();
        }
        charge = created;
    }
    const { year, month, date: day } = parts(change.payday.getTime());
    const { hours, minutes } = parts(charge.date.getTime());
    const date = at(year, month, day, hours, minutes);
    return yield* recordLedgerChange(db, editEntry(db, charge.id, { date }, anchorDayOf(charge, zone)));
});

const reminders = (db: Database) =>
    Effect.forkDetach(logged("Subscription reminder sync failed")(syncSubscriptionReminders(db)));

export const saveToday = Effect.fn("OriToday.save")(function* saveToday(db: Database, change: TodayChange, at?: Date) {
    const { changes } = yield* transaction(
        db,
        Effect.gen(function* write() {
            const now = at ?? (yield* DateTime.nowAsDate);
            if (change.kind !== "raise") {
                return yield* changeBill(db, change, now);
            }
            const { budget, amount } = change;
            const table = budget.main ? mainBudget : budgets;
            const [row] = db.select().from(table).where(eq(table.id, budget.id)).all();
            if (
                !row ||
                row.deletedAt !== null ||
                row.updatedAt.getTime() !== budget.updatedAt.getTime() ||
                budget.carry !== 0 ||
                row.amount !== budget.amount ||
                now >= budget.window.end ||
                now < budget.window.start ||
                (row.currency ?? (yield* Meta.get(db, "currency"))) !== budget.currency
            ) {
                return yield* new TodayStale();
            }
            const patch = { amount, amountCurrency: budget.currency };
            return yield* recordLedgerChange(
                db,
                budget.main
                    ? budgetsRepo.patchMainBudget(db, budget.id, patch)
                    : budgetsRepo.patchBudget(db, budget.id, patch)
            );
        }),
        (cause) => new TodayError({ cause })
    );
    yield* reminders(db);
    return changes;
});

export const undoToday = Effect.fn("OriToday.undo")(function* undoToday(db: Database, changes: readonly RowChange[]) {
    yield* undoLedgerChange(db, changes);
    yield* reminders(db);
});

export const dismissToday = (db: Database, dismiss: Dismissal) =>
    transaction(
        db,
        Effect.gen(function* dismissMatter() {
            const now = yield* DateTime.nowAsDate;
            const prior = yield* Meta.get(db, "oriTodayDismissed");
            yield* Meta.set(
                db,
                "oriTodayDismissed",
                activeDismissals([...prior.filter((item) => item.key !== dismiss.key), dismiss], now)
            );
        }),
        (cause) => new TodayError({ cause })
    );
