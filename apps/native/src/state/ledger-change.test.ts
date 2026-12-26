import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { describe, expect, it } from "vite-plus/test";

import { accountsRepo } from "@/data/accounts-core";
import { SYNCED_TABLES } from "@/data/sync-tables";
import { getTransactionById, transactionsRepo } from "@/data/transactions-core";
import type { TransactionInput } from "@/data/transactions-core";
import { transfersRepo } from "@/data/transfers-core";
import type { Database } from "@/db/client";
import { transactionalDatabase } from "@/db/test-database";

import { recordLedgerChange, undoLedgerChange } from "./ledger-change";

const DAY = new Date(Date.UTC(2026, 11, 20, 12));

const lunch = (over: Partial<TransactionInput> = {}): TransactionInput => ({
    accountId: null,
    amount: 12.34,
    categoryId: null,
    currency: "USD",
    date: DAY,
    details: null,
    income: false,
    note: "Lunch",
    onceRecurring: false,
    recurringCoefficient: 1,
    recurringEndDate: null,
    recurringType: RECURRING_TYPE.none,
    reminderLeadDays: null,
    ...over,
});

/** Every live row, without the stamps an undo has to move. */
function ledger(db: Database) {
    return Object.fromEntries(
        SYNCED_TABLES.filter((table) => table !== "appMeta").map((table) => [
            table,
            db
                .all<Record<string, unknown>>(
                    sql`SELECT * FROM ${sql.identifier(table)} WHERE deletedAt IS NULL ORDER BY id`
                )
                .map(({ restoredAt: _restored, updatedAt: _updated, ...row }) => row),
        ])
    );
}

const FEE = { amount: null, categoryId: null, currency: "USD", note: "Fee", rate: 0.03 } as const;

describe("ledger change", () => {
    it("takes back an add, an edit and two deletes as one, leaving the ledger as it was", async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        const run = Effect.runPromise;
        const from = await run(accountsRepo.create(db, { currency: "USD", name: "Banesco" }));
        const to = await run(accountsRepo.create(db, { currency: "USD", name: "Zinli" }));
        const edited = await run(transactionsRepo.create(db, lunch({ amount: 0.1 + 0.2, fee: FEE })));
        const deleted = await run(transactionsRepo.create(db, lunch({ fee: FEE, note: "Taxi" })));
        const moved = await run(
            transfersRepo.create(db, {
                date: DAY,
                exchangeRate: null,
                exchangeRateType: null,
                fees: { destination: { amount: 1.5 }, source: { amount: 2 } },
                fromAccountId: from,
                fromAmount: 50,
                fromCurrency: "USD",
                toAccountId: to,
                toAmount: 50,
                toCurrency: "USD",
            })
        );
        const before = ledger(db);

        const { changes } = await run(
            recordLedgerChange(
                db,
                Effect.gen(function* plan() {
                    yield* transactionsRepo.create(db, lunch({ fee: FEE, note: "Coffee" }));
                    yield* transactionsRepo.update(db, edited, lunch({ amount: 9, note: "Dinner" }));
                    yield* transactionsRepo.remove(db, deleted);
                    yield* transfersRepo.softDelete(db, moved);
                })
            )
        );
        expect(ledger(db)).not.toStrictEqual(before);

        await run(undoLedgerChange(db, changes));
        expect(ledger(db)).toStrictEqual(before);
    });

    it("leaves what something else changed since, instead of putting an older value over it", async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        const id = await Effect.runPromise(transactionsRepo.create(db, lunch({ amount: 12, note: "Lunch" })));
        const { changes } = await Effect.runPromise(
            recordLedgerChange(db, transactionsRepo.update(db, id, lunch({ amount: 20, note: "Dinner" })))
        );
        await Effect.runPromise(transactionsRepo.update(db, id, lunch({ amount: 25, note: "Dinner" })));
        await Effect.runPromise(undoLedgerChange(db, changes));
        expect(getTransactionById(db, id)).toMatchObject({ amount: 25, note: "Lunch" });
    });

    it("writes nothing when a later step fails", async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        const kept = await Effect.runPromise(transactionsRepo.create(db, lunch()));
        const before = ledger(db);
        const exit = await Effect.runPromiseExit(
            recordLedgerChange(
                db,
                Effect.gen(function* plan() {
                    yield* transactionsRepo.create(db, lunch({ note: "Coffee" }));
                    yield* transactionsRepo.remove(db, kept);
                    return yield* Effect.fail("no such account");
                })
            )
        );
        expect(Exit.isFailure(exit)).toBe(true);
        expect(ledger(db)).toStrictEqual(before);
        // The next one still opens and closes its journal.
        const next = await Effect.runPromise(recordLedgerChange(db, transactionsRepo.remove(db, kept)));
        expect(next.changes.map(({ id }) => id)).toStrictEqual([kept]);
    });

    it("keeps a schedule's next charge when undoing the delete of the one that carried it", async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        const rent = await Effect.runPromise(
            transactionsRepo.create(
                db,
                lunch({
                    date: new Date(Date.now() - 5 * 86_400_000),
                    fee: FEE,
                    note: "Rent",
                    onceRecurring: true,
                    recurringType: RECURRING_TYPE.monthly,
                })
            )
        );
        const { changes } = await Effect.runPromise(recordLedgerChange(db, transactionsRepo.remove(db, rent)));
        await Effect.runPromise(undoLedgerChange(db, changes));

        const rows = db.all<{ feeForId: string | null; id: string; recurringType: number }>(
            sql`SELECT id, feeForId, recurringType FROM transactions WHERE deletedAt IS NULL`
        );
        const charges = rows.filter((row) => row.feeForId === null);
        expect(charges).toHaveLength(2);
        expect(
            charges.filter((row) => row.recurringType === RECURRING_TYPE.monthly).map((row) => row.id)
        ).not.toContain(rent);
        expect(rows.filter((row) => row.feeForId !== null)).toHaveLength(2);
    });
});
