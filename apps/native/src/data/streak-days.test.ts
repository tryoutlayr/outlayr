import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vite-plus/test";

import { accounts, transactions, transfers } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";
import { dayNumberKey } from "@/domain/streak";

import { entryDays } from "./streak-days";

// Only the hook reads it, and it reaches the native runtime.
vi.mock("./use-deferred-delete", () => ({ usePendingDeletes: () => null }));

const zone = namedZone("America/New_York");
if (zone === null) {
    throw new Error("zone missing");
}
const { at } = zonedCalendar(zone);

function ledger(dates: readonly Date[], deletedAt: Date | null = null) {
    const db = migratedDatabase({ foreignKeys: false });
    add(db, dates, deletedAt);
    return db;
}

function add(db: ReturnType<typeof migratedDatabase>, dates: readonly Date[], deletedAt: Date | null = null) {
    for (const date of dates) {
        db.insert(transactions)
            .values({
                amount: 5,
                date,
                day: date,
                deletedAt,
                id: `${date.getTime()}-${deletedAt === null ? "live" : "gone"}`,
                income: false,
                month: date,
                updatedAt: date,
            })
            .run();
    }
}

const keys = (db: ReturnType<typeof migratedDatabase>, now: Date) =>
    entryDays(db, now.getTime(), zone).map(dayNumberKey);

describe("entryDays", () => {
    it("files late evenings and early mornings on their own day across both clock changes", () => {
        // 23 and 25 hour days: a fixed 24 hour step skips the last minute before each, or the first after midnight.
        const db = ledger([
            at(2026, 2, 7, 23, 59),
            at(2026, 2, 8, 23, 59),
            at(2026, 2, 9, 0, 0),
            at(2026, 9, 31, 23, 59),
            at(2026, 10, 1, 0, 0),
            at(2026, 10, 1, 23, 59),
            at(2026, 10, 2, 0, 1),
        ]);

        expect(keys(db, at(2026, 10, 3, 12))).toStrictEqual([
            "2026-03-07",
            "2026-03-08",
            "2026-03-09",
            "2026-10-31",
            "2026-11-01",
            "2026-11-02",
        ]);
    });

    it("leaves out deleted entries and ones still to come, and counts transfers", () => {
        const db = ledger([at(2026, 5, 1, 9), at(2026, 5, 4, 18)]);
        add(db, [at(2026, 5, 2, 9)], at(2026, 5, 2, 10));
        const day = at(2026, 5, 3, 9);
        db.insert(accounts)
            .values(
                ["a", "b"].map((id) => ({
                    currency: "USD",
                    dateCreated: day,
                    id,
                    initialBalanceDate: day,
                    name: id,
                    updatedAt: day,
                }))
            )
            .run();
        db.insert(transfers)
            .values({
                date: day,
                dateCreated: day,
                day,
                fromAccountId: "a",
                fromAmount: 5,
                fromCurrency: "USD",
                id: "t",
                month: day,
                toAccountId: "b",
                toAmount: 5,
                toCurrency: "USD",
                updatedAt: day,
            })
            .run();

        expect(keys(db, at(2026, 5, 4, 12))).toStrictEqual(["2026-06-01", "2026-06-03"]);
        expect(keys(db, at(2026, 5, 4, 20))).toStrictEqual(["2026-06-01", "2026-06-03", "2026-06-04"]);
    });

    it("steps down the index on a long ledger instead of walking its rows", () => {
        const db = migratedDatabase({ foreignKeys: false });
        const now = at(2026, 5, 4, 12).getTime();
        db.run(sql`
            WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 39999)
            INSERT INTO transactions (id, amount, income, date, day, month, updatedAt)
            SELECT i, 5, 0, ${now} - i * 7200000, ${now}, ${now}, ${now} FROM n
        `);

        const started = performance.now();
        expect(entryDays(db, now, zone)).toHaveLength(3334);
        // About 50 ms. Walking the rows took 20 s, and froze the Log.
        expect(performance.now() - started).toBeLessThan(2000);
    });
});
