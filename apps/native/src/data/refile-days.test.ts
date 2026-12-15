import { DAY_MS, filedOn } from "@outlayr/money/ledger-zone";
import { namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { outbox, transactions, transfers } from "@/db/schema";
import { migratedSqlite, testDatabase, transactionalDatabase, withAsyncTransactions } from "@/db/test-database";

import { Meta } from "./app-meta-core";
import { filingPieces, refileDays } from "./refile-days";
import { setHomeTimeZone } from "./settings-core";

function zone(name: string) {
    const result = namedZone(name);
    expect.assert(result);
    return result;
}

const madrid = zone("Europe/Madrid");
const caracas = zone("America/Caracas");

describe("re-filing local ledger days", () => {
    it.each([
        "America/Santiago",
        "Asia/Beirut",
        "Pacific/Apia",
        "Australia/Lord_Howe",
        "Asia/Kathmandu",
        "Europe/Madrid",
        "America/Caracas",
    ])("files every instant in %s the way a row-by-row pass would", (name) => {
        const { offsetAt } = zone(name);
        const instants: number[] = [];
        for (let at = Date.UTC(2010, 0, 1); at < Date.UTC(2027, 0, 1); at += 3 * 60 * 60 * 1000 + 7 * 60 * 1000) {
            instants.push(at);
            if (offsetAt(at) !== offsetAt(at + 3 * 60 * 60 * 1000)) {
                for (let edge = at; edge < at + 3 * 60 * 60 * 1000; edge += 60 * 1000) {
                    instants.push(edge - 1, edge);
                }
            }
        }
        const utcDays = [...new Set(instants.map((at) => Math.floor(at / DAY_MS) * DAY_MS))];
        const pieces = filingPieces(utcDays, offsetAt);
        let index = 0;
        for (const at of instants.toSorted((a, b) => a - b)) {
            while ((pieces[index]?.[1] ?? Infinity) <= at) {
                index += 1;
            }
            const piece = pieces[index];
            expect.assert(piece && piece[0] <= at, `${name} has no piece for ${new Date(at).toISOString()}`);
            expect({ at, day: piece[2], month: piece[3] }).toStrictEqual({ at, ...filedOn(at, offsetAt) });
        }
    });

    it("repairs a row filed during a round trip before the watcher runs", async () => {
        const db = transactionalDatabase();
        await Effect.runPromise(setHomeTimeZone(db, "America/Caracas"));
        await Effect.runPromise(refileDays(db, null));
        await Effect.runPromise(setHomeTimeZone(db, "Europe/Madrid"));
        const date = new Date("2024-04-01T01:30:00Z");
        const { day, month } = zonedCalendar(madrid).calendar(date);
        await db
            .insert(transactions)
            .values({ amount: 10, date, day, id: "late", income: false, month, updatedAt: date });
        await Effect.runPromise(setHomeTimeZone(db, "America/Caracas"));

        await expect(Effect.runPromise(refileDays(db, null))).resolves.toMatchObject({ changed: 1 });
        await expect(db.select().from(transactions)).resolves.toMatchObject([
            { day: new Date("2024-03-31T04:00:00Z"), month: new Date("2024-03-01T04:00:00Z") },
        ]);
    });

    it("moves entries and transfers across month and DST boundaries without changing their sync versions", async () => {
        const db = transactionalDatabase({ foreignKeys: false });
        const from = zonedCalendar(madrid);
        const to = zonedCalendar(caracas);
        const dates = [
            from.at(2024, 2, 31, 0, 30),
            from.at(2024, 2, 31, 23, 30),
            from.at(2024, 3, 1, 0, 30),
            from.at(2024, 9, 27, 0, 30),
            from.at(2024, 9, 27, 23, 30),
            to.at(2024, 11, 31, 23, 30),
            to.at(2025, 0, 1, 0, 30),
        ];
        const totals = new Map<number, number>();
        for (const [i, date] of dates.entries()) {
            const { day, month } = from.calendar(date);
            const row = { date, day, id: String(i), month, updatedAt: date };
            const amount = i + 1;
            await db.insert(transactions).values({ ...row, amount, income: false });
            await db.insert(transfers).values({
                ...row,
                dateCreated: date,
                fromAccountId: "a",
                fromAmount: amount,
                fromCurrency: "USD",
                toAccountId: "b",
                toAmount: amount,
                toCurrency: "USD",
            });
            const key = to.calendar(date).month.getTime();
            totals.set(key, (totals.get(key) ?? 0) + amount);
        }
        await Effect.runPromise(Meta.set(db, "dayZone", "Europe/Madrid"));
        await Effect.runPromise(Meta.set(db, "syncEnabled", true));
        const { changed } = await Effect.runPromise(refileDays(db, caracas));
        expect(changed).toBe(dates.length * 2);

        for (const table of [transactions, transfers]) {
            const rows = await db
                .select({ date: table.date, day: table.day, month: table.month, updatedAt: table.updatedAt })
                .from(table)
                .orderBy(table.id);
            expect(rows).toStrictEqual(
                dates.map((date) => {
                    const { day, month } = to.calendar(date);
                    return { date, day, month, updatedAt: date };
                })
            );
        }
        const months = await db
            .select({ month: transactions.month, amount: sql<number>`sum(${transactions.amount})` })
            .from(transactions)
            .groupBy(transactions.month);
        expect(new Map(months.map(({ month, amount }) => [month.getTime(), amount]))).toStrictEqual(totals);
        await expect(db.select().from(outbox)).resolves.toStrictEqual([]);

        await db.update(transactions).set({ amount: 99 }).where(eq(transactions.id, "0"));
        await db
            .update(transfers)
            .set({ date: new Date(0) })
            .where(eq(transfers.id, "0"));
        await expect(
            db.select({ id: outbox.localId, table: outbox.tableName }).from(outbox).orderBy(outbox.seq)
        ).resolves.toStrictEqual([
            { id: "0", table: "transactions" },
            { id: "0", table: "transfers" },
        ]);
    });

    it("files a transfer on a new UTC day inserted while transactions are being re-filed", async () => {
        const sqlite = migratedSqlite({ foreignKeys: false });
        withAsyncTransactions(sqlite);
        const db = testDatabase(sqlite);
        const date = new Date("2024-04-01T01:00Z");
        const { day, month } = zonedCalendar(madrid).calendar(date);
        await db
            .insert(transactions)
            .values({ amount: 1, date, day, id: "first", income: false, month, updatedAt: date });

        const later = new Date("2024-06-01T01:00Z");
        const original = zonedCalendar(madrid).calendar(later);
        sqlite.exec(`CREATE TRIGGER add_transfer AFTER UPDATE OF day ON transactions BEGIN
            INSERT INTO transfers (id, date, day, month, updatedAt, dateCreated,
                fromAccountId, fromAmount, fromCurrency, toAccountId, toAmount, toCurrency)
            VALUES ('late', ${later.getTime()}, ${original.day.getTime()}, ${original.month.getTime()},
                1, 1, 'a', 1, 'USD', 'b', 1, 'USD');
        END`);

        await Effect.runPromise(refileDays(db, caracas));
        const target = zonedCalendar(caracas).calendar(later);
        await expect(db.select({ day: transfers.day, month: transfers.month }).from(transfers)).resolves.toStrictEqual([
            { day: target.day, month: target.month },
        ]);
    });

    it("resumes after a failed second batch without rewriting the first or stamping an incomplete ledger", async () => {
        const sqlite = migratedSqlite();
        withAsyncTransactions(sqlite);
        const db = testDatabase(sqlite);
        const date = new Date("2024-04-01T01:00Z");
        const original = zonedCalendar(madrid).calendar(date);
        const target = zonedCalendar(caracas).calendar(date);
        const insert = sqlite.prepare(
            "INSERT INTO transactions (id, date, day, month, amount, income, updatedAt) VALUES (?, ?, ?, ?, 1, 0, 1)"
        );
        for (let id = 0; id < 2002; id += 1) {
            insert.run(String(id).padStart(4, "0"), date.getTime(), original.day.getTime(), original.month.getTime());
        }
        await Effect.runPromise(Meta.set(db, "dayZone", "Europe/Madrid"));
        sqlite.exec(`CREATE TRIGGER interrupt BEFORE UPDATE ON transactions WHEN OLD.id = '2001'
            BEGIN SELECT RAISE(ABORT, 'interrupted'); END`);
        await expect(Effect.runPromise(refileDays(db, caracas))).rejects.toThrow();
        expect(["America/Caracas", "Europe/Madrid"]).not.toContain(Meta.getSync(db, "dayZone"));
        const converted = () =>
            sqlite
                .prepare("SELECT count(*) FROM transactions WHERE day = ? AND month = ?")
                .pluck()
                .get(target.day.getTime(), target.month.getTime());
        expect(converted()).toBe(2000);
        sqlite.exec("DROP TRIGGER interrupt");
        expect((await Effect.runPromise(refileDays(db, caracas))).changed).toBe(2);
        expect(converted()).toBe(2002);
        expect(Meta.getSync(db, "dayZone")).toBe("America/Caracas");
    });

    it("leaves the zone unstamped when a restore lands between batches, so the next pass redoes it", async () => {
        const sqlite = migratedSqlite();
        withAsyncTransactions(sqlite);
        const db = testDatabase(sqlite);
        const date = new Date("2024-04-01T01:00Z");
        const original = zonedCalendar(madrid).calendar(date);
        const target = zonedCalendar(caracas).calendar(date);
        const insert = sqlite.prepare(
            "INSERT INTO transactions (id, date, day, month, amount, income, updatedAt) VALUES (?, ?, ?, ?, 1, 0, 1)"
        );
        for (let id = 0; id < 2002; id += 1) {
            insert.run(String(id).padStart(4, "0"), date.getTime(), original.day.getTime(), original.month.getTime());
        }
        await Effect.runPromise(Meta.set(db, "dayZone", "Europe/Madrid"));
        // What restoreArchive does: drop the marker and bring back rows the pass already moved.
        sqlite.exec(`CREATE TRIGGER restore AFTER UPDATE OF day ON transactions WHEN NEW.id = '2001' BEGIN
            DELETE FROM appMeta WHERE key = 'dayZone';
            UPDATE transactions SET day = ${original.day.getTime()}, month = ${original.month.getTime()} WHERE id = '0000';
        END`);
        await Effect.runPromise(refileDays(db, caracas));
        sqlite.exec("DROP TRIGGER restore");
        expect(Meta.getSync(db, "dayZone")).toBeNull();

        expect((await Effect.runPromise(refileDays(db, caracas))).changed).toBe(1);
        expect(
            sqlite
                .prepare("SELECT count(*) FROM transactions WHERE day = ? AND month = ?")
                .pluck()
                .get(target.day.getTime(), target.month.getTime())
        ).toBe(2002);
        expect(Meta.getSync(db, "dayZone")).toBe("America/Caracas");
    });
});
