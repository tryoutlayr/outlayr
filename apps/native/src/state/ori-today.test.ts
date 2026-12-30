import { occurrenceId } from "@outlayr/money/occurrence";
import { landingDate, RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";
import { describe, expect, it, vi, test } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { budgetsRepo } from "@/data/budgets-core";
import { ledgerZoneOf } from "@/data/ledger-zone";
import { backfillAllRecurring } from "@/data/recurrence-backfill";
import { getTransactionById, transactionsRepo } from "@/data/transactions-core";
import { transactions, mainBudget } from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { canMoveBill } from "@/domain/ori-today";

import { saveToday, undoToday } from "./ori-today";

vi.mock("@/lib/subscription-reminder-sync", () => ({ syncSubscriptionReminders: () => Effect.void }));
vi.mock("./surfaces-commands", () => ({ rearmInstallmentReminders: () => undefined }));

const run = Effect.runPromise;
const now = new Date("2026-03-05T18:00:00Z");
const original = new Date("2026-03-07T15:30:00Z");
const payday = new Date("2026-03-10T04:00:00Z");
const april = new Date("2026-04-07T14:30:00Z");

async function rent(projected: boolean) {
    const db = transactionalDatabase({ foreignKeys: false });
    await run(Meta.set(db, "homeTimeZone", "America/New_York"));
    const zone = await run(ledgerZoneOf(db));
    const id = await run(
        transactionsRepo.create(db, {
            accountId: null,
            amount: 850,
            categoryId: null,
            currency: "USD",
            date: projected ? new Date("2026-02-07T15:30:00Z") : original,
            details: null,
            income: false,
            note: "Rent",
            onceRecurring: true,
            recurringCoefficient: 1,
            recurringEndDate: null,
            recurringType: RECURRING_TYPE.monthly,
            reminderLeadDays: 2,
        })
    );
    const row = getTransactionById(db, id);
    if (!row) {
        throw new Error("Missing rent");
    }
    const bill = { ...row, canEnd: true, date: landingDate(row, now, zone), feeUpdatedAt: null };
    const pendingId = projected ? occurrenceId(id, original) : id;
    const live = () =>
        db
            .select()
            .from(transactions)
            .all()
            .filter((entry) => !entry.deletedAt);
    return { bill, db, id, pendingId, zone, live };
}

describe.each([true, false])("rent with a projected occurrence: %s", (projected) => {
    it("keeps local time across DST and the April anchor after moving March", async () => {
        const { bill, db, pendingId } = await rent(projected);
        await run(saveToday(db, { kind: "move", bill, payday }, now));
        expect(getTransactionById(db, pendingId)).toMatchObject({
            date: new Date("2026-03-10T14:30:00Z"),
            recurringAnchorDay: 7,
            reminderLeadDays: 2,
        });
        await run(backfillAllRecurring(db, april));
        expect(getTransactionById(db, occurrenceId(pendingId, april))).toMatchObject({ date: april, deletedAt: null });
    });

    it("undo keeps March live and April still posts once", async () => {
        const { bill, db, pendingId, live } = await rent(projected);
        const changes = await run(saveToday(db, { kind: "move", bill, payday }, now));
        await run(undoToday(db, changes));
        expect(getTransactionById(db, pendingId)).toMatchObject({
            date: original,
            deletedAt: null,
            recurringType: RECURRING_TYPE.monthly,
            reminderLeadDays: 2,
        });
        await run(backfillAllRecurring(db, april));
        expect(
            live()
                .map((row) => row.date)
                .filter((date) => date >= now)
        ).toStrictEqual([original, april]);
    });

    it("ends the schedule without leaving a pending bill or deleting past charges, and restores it on undo", async () => {
        const { bill, db, id, live } = await rent(projected);
        const changes = await run(saveToday(db, { kind: "cancel", bill }, now));
        await run(backfillAllRecurring(db, april));
        expect(live().map((row) => row.id)).toStrictEqual(projected ? [id] : []);
        await run(undoToday(db, changes));
        expect(getTransactionById(db, id)).toMatchObject({
            deletedAt: null,
            recurringType: RECURRING_TYPE.monthly,
            reminderLeadDays: 2,
        });
        await run(backfillAllRecurring(db, april));
        expect(
            live()
                .map((row) => row.date)
                .filter((date) => date >= now)
        ).toStrictEqual([original, april]);
    });
});

test("refuses a stale projection before handing the schedule forward", async () => {
    const { bill, db, id, live } = await rent(true);
    await run(transactionsRepo.stopRecurring(db, id));
    await expect(run(saveToday(db, { kind: "move", bill, payday }, now))).rejects.toThrow();
    expect(live().map((row) => row.id)).toStrictEqual([id]);
});

test("never offers to move a monthly bill into another ledger month", async () => {
    const { bill, zone } = await rent(false);
    const { at } = zonedCalendar(zone);
    const end = { ...bill, date: at(2026, 2, 30) };
    expect(canMoveBill(end, at(2026, 2, 31), zone)).toBe(true);
    expect(canMoveBill(end, at(2026, 3, 1), zone)).toBe(false);
});

test("raising a budget after changing display currency keeps its original unit through undo", async () => {
    const db = transactionalDatabase({ foreignKeys: false });
    await run(Meta.set(db, "currency", "USD"));
    const id = await run(budgetsRepo.createMainBudget(db, { amount: 400, type: 3 }));
    await run(Meta.set(db, "currency", "EUR"));
    const read = () => db.select().from(mainBudget).all()[0];
    const row = read();
    if (!row) {
        throw new Error("Missing budget");
    }
    const budget = {
        id,
        main: true,
        name: "Everything",
        amount: 400,
        carry: 0,
        currency: "USD",
        spent: 348,
        window: { start: new Date("2026-03-01"), end: new Date("2026-04-01") },
        updatedAt: row.updatedAt,
    };
    const changes = await run(saveToday(db, { kind: "raise", budget, amount: 450 }, now));
    expect(read()).toMatchObject({ currency: "USD", amount: 450 });
    await run(undoToday(db, changes));
    expect(read()).toMatchObject({ currency: "USD", amount: 400 });
});
