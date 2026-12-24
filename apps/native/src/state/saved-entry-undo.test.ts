import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { eq, isNull, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { accountsRepo } from "@/data/accounts-core";
import { cardFeeFor } from "@/data/card-fees-core";
import { backfillAllRecurring } from "@/data/recurrence-backfill";
import { transactionsRepo } from "@/data/transactions-core";
import { transfersRepo } from "@/data/transfers-core";
import type { Database } from "@/db/client";
import { transactions, transfers } from "@/db/schema";
import { migratedDatabase, transactionalDatabase } from "@/db/test-database";

import { undoSavedEntry } from "./saved-entry-undo";

const DAY = new Date(Date.UTC(2026, 11, 21, 12));
const FEE = { amount: null, categoryId: null, currency: "USD", note: "Fee", rate: 0.03 } as const;

const liveRows = (db: Database) => db.select().from(transactions).where(isNull(transactions.deletedAt)).all();

describe("undoSavedEntry", () => {
    it("removes a transfer, both legs' fees and the transfer row through the row commit", async () => {
        const db = migratedDatabase({ foreignKeys: false });
        const from = await Effect.runPromise(accountsRepo.create(db, { currency: "USD", name: "Banesco" }));
        const to = await Effect.runPromise(accountsRepo.create(db, { currency: "USD", name: "Zinli" }));
        const id = await Effect.runPromise(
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
        const fees = await db.select().from(transactions).where(eq(transactions.transferId, id));
        expect(fees).toHaveLength(2);

        await Effect.runPromise(undoSavedEntry(db, id));

        const [transfer] = await db.select().from(transfers).where(eq(transfers.id, id));
        expect(transfer?.deletedAt).not.toBeNull();
        const after = await db.select().from(transactions).where(eq(transactions.transferId, id));
        expect(after.every((row) => row.deletedAt !== null)).toBe(true);
    });

    it("removes a purchase with its card fee and leaves the accounts and categories behind", async () => {
        const db = migratedDatabase({ foreignKeys: false });
        const id = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: null,
                amount: 30,
                categoryId: null,
                currency: "USD",
                date: DAY,
                details: null,
                fee: FEE,
                income: false,
                note: "Farmatodo",
            })
        );
        const fee = cardFeeFor(db, id);
        expect(fee).not.toBeNull();
        expect(liveRows(db)).toHaveLength(2);

        await Effect.runPromise(undoSavedEntry(db, id));

        expect(liveRows(db)).toStrictEqual([]);
        const rows = await db.select().from(transactions);
        expect(rows.find((row) => row.id === id)?.deletedAt).not.toBeNull();
        expect(rows.find((row) => row.id === fee?.id)?.deletedAt).not.toBeNull();
    });

    it("removes charges a foreground sweep filled in, without minting a successor or touching another subscription", async () => {
        const db = migratedDatabase({ foreignKeys: false });
        const start = new Date(2026, 9, 21, 12);
        const id = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: null,
                amount: 15,
                categoryId: null,
                currency: "USD",
                date: start,
                details: null,
                fee: FEE,
                income: false,
                note: "Netflix",
                onceRecurring: true,
                recurringCoefficient: 1,
                recurringType: RECURRING_TYPE.monthly,
            })
        );
        const other = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: null,
                amount: 9,
                categoryId: null,
                currency: "USD",
                date: new Date(2026, 10, 2, 12),
                details: null,
                income: false,
                note: "Spotify",
                onceRecurring: true,
                recurringCoefficient: 1,
                recurringType: RECURRING_TYPE.monthly,
            })
        );
        await Effect.runPromise(backfillAllRecurring(db, DAY));
        await Effect.runPromise(backfillAllRecurring(db, new Date(Date.UTC(2027, 0, 22, 12))));
        const kept = liveRows(db).filter((row) => row.note === "Spotify");
        expect(kept.map((row) => row.id)).toContain(other);
        expect(liveRows(db).filter((row) => row.note === "Netflix").length).toBeGreaterThan(1);

        await Effect.runPromise(undoSavedEntry(db, id));

        expect(liveRows(db)).toStrictEqual(kept);
    });

    it("leaves every row in place when one of them cannot be removed", async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        const id = await Effect.runPromise(
            transactionsRepo.create(db, {
                accountId: null,
                amount: 15,
                categoryId: null,
                currency: "USD",
                date: new Date(2026, 9, 21, 12),
                details: null,
                income: false,
                note: "Netflix",
                onceRecurring: true,
                recurringCoefficient: 1,
                recurringType: RECURRING_TYPE.monthly,
            })
        );
        await Effect.runPromise(backfillAllRecurring(db, DAY));
        const before = liveRows(db);
        db.run(sql`
            CREATE TRIGGER keep_last BEFORE UPDATE ON transactions
            WHEN NEW.deletedAt IS NOT NULL AND OLD.id <> ${sql.raw(`'${id}'`)}
            BEGIN SELECT RAISE(ABORT, 'kept'); END;
        `);

        await expect(Effect.runPromise(undoSavedEntry(db, id))).rejects.toThrow();

        expect(liveRows(db)).toStrictEqual(before);
    });
});
