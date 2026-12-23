import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { transactionsRepo } from "@/data/transactions-core";
import { transactions } from "@/db/schema";
import { migratedSqlite, testDatabase, withAsyncTransactions } from "@/db/test-database";
import { LAST_DAY } from "@/domain/payday";

import { savePayday } from "./payday-commands";
import type { PaydayInput } from "./payday-commands";

vi.mock("expo-notifications", () => ({}));

function ledger() {
    const sqlite = migratedSqlite({ foreignKeys: false });
    withAsyncTransactions(sqlite);
    return { db: testDatabase(sqlite), sqlite };
}

const save = (input: Pick<PaydayInput, "db" | "next" | "pattern">) =>
    Effect.runPromise(savePayday({ accountId: null, amount: 1200, currency: "USD", name: "Payday", ...input }));

beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2027, 1, 20, 9), toFake: ["Date"] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("savePayday", () => {
    it("keeps a last-day payday on the last day after its February amount is edited", async () => {
        const { db } = ledger();
        await save({ db, next: new Date(2027, 1, 28), pattern: { day: LAST_DAY, kind: "monthly" } });
        const [row] = await db.select().from(transactions);
        if (row === undefined) {
            throw new Error("The payday did not save");
        }
        expect(row).toMatchObject({ income: true, recurringAnchorDay: 31, recurringType: RECURRING_TYPE.monthly });

        const edit = {
            amount: 1300,
            categoryId: row.categoryId,
            currency: "USD",
            date: row.date,
            details: null,
            income: true,
            note: "Payday",
            onceRecurring: true,
            recurringType: RECURRING_TYPE.monthly,
        };
        await Effect.runPromise(transactionsRepo.update(db, row.id, edit));
        await expect(db.select().from(transactions)).resolves.toMatchObject([{ recurringAnchorDay: 31 }]);

        await Effect.runPromise(transactionsRepo.update(db, row.id, { ...edit, date: new Date(2027, 2, 5, 12) }));
        await expect(db.select().from(transactions)).resolves.toMatchObject([{ recurringAnchorDay: 5 }]);
    });

    it("saves neither half of a twice-a-month payday when the second fails", async () => {
        const { db, sqlite } = ledger();
        sqlite.exec(
            "CREATE TRIGGER second_fails BEFORE INSERT ON transactions WHEN (SELECT count(*) FROM transactions) = 1 BEGIN SELECT RAISE(ABORT, 'full'); END"
        );
        const pattern = { days: [15, LAST_DAY], kind: "twice" } as const;

        await expect(save({ db, next: new Date(2027, 1, 28), pattern })).rejects.toThrow("Transaction create failed");
        await expect(db.select().from(transactions)).resolves.toStrictEqual([]);
    });

    it("saves one paycheck that never repeats when pay varies", async () => {
        const { db } = ledger();
        await save({ db, next: new Date(2027, 1, 26), pattern: null });

        const rows = await db.select().from(transactions);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ income: true, recurringAnchorDay: null });
        expect(rows[0]?.recurringType ?? RECURRING_TYPE.none).toBe(RECURRING_TYPE.none);
        await expect(Effect.runPromise(Meta.get(db, "payVaries"))).resolves.toBe(true);
    });
});
