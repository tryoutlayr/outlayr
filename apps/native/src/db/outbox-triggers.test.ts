import BetterSqlite3 from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { META_NAMES } from "@/data/app-meta-registry";
import { SYNCED_SPECS } from "@/data/sync-tables";
import { ensureOutboxTriggers, outboxTriggers } from "@/db/outbox-triggers";
import { applyMigrations, migratedSqlite, testDatabase } from "@/db/test-database";
import { itemAt } from "@/lib/test-items";

function declaredTriggers(sqlite: BetterSqlite3.Database): Record<string, string> {
    const rows = sqlite.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").all() as {
        name: string;
        sql: string;
    }[];
    return Object.fromEntries(rows.map((row) => [row.name, row.sql]));
}

const QUOTED = /'([^']+)'/g;

interface OutboxRow {
    localId: string;
    seq: number;
    tableName: string;
}

function outbox(sqlite: BetterSqlite3.Database): OutboxRow[] {
    return sqlite.prepare("SELECT seq, tableName, localId FROM outbox ORDER BY seq").all() as OutboxRow[];
}

function setMeta(sqlite: BetterSqlite3.Database, key: string, value: string): void {
    sqlite
        .prepare("INSERT INTO appMeta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(key, value);
}

function enableSync(sqlite: BetterSqlite3.Database): void {
    setMeta(sqlite, "syncEnabled", "1");
}

function addCategory(sqlite: BetterSqlite3.Database, id: string): void {
    sqlite
        .prepare("INSERT INTO categories (id, name, income, sortOrder, updatedAt) VALUES (?, ?, 0, 0, 1)")
        .run(id, id);
}

function addTransaction(sqlite: BetterSqlite3.Database, id: string): void {
    sqlite
        .prepare(
            "INSERT INTO transactions (id, amount, income, note, date, day, month, " +
                "onceRecurring, recurringType, recurringCoefficient, updatedAt) " +
                "VALUES (?, 1, 0, '', 1, 1, 1, 0, 0, 1, 1)"
        )
        .run(id);
}

function addAccount(sqlite: BetterSqlite3.Database, id: string): void {
    sqlite
        .prepare(
            "INSERT INTO accounts (id, name, currency, initialBalance, " +
                "initialBalanceDate, sortOrder, dateCreated, updatedAt) " +
                "VALUES (?, ?, 'USD', 0, 1, 0, 1, 1)"
        )
        .run(id, id);
}

function applyPulledTransaction(sqlite: BetterSqlite3.Database, id: string, amount: number): void {
    sqlite
        .prepare(
            `INSERT INTO transactions (id, amount, income, date, day, month, updatedAt)
             VALUES (?, ?, 0, 1, 1, 1, 2)
             ON CONFLICT(id) DO UPDATE SET amount = excluded.amount, updatedAt = excluded.updatedAt`
        )
        .run(id, amount);
}

describe("outbox triggers", () => {
    let sqlite: BetterSqlite3.Database;

    beforeEach(() => {
        sqlite = migratedSqlite();
    });

    it("enqueues nothing until sync is switched on", () => {
        addCategory(sqlite, "c1");
        addTransaction(sqlite, "t1");
        sqlite.prepare("UPDATE transactions SET note = 'x'").run();

        expect(outbox(sqlite)).toStrictEqual([]);
    });

    it("enqueues an insert on every replicated table", () => {
        enableSync(sqlite);

        addCategory(sqlite, "c1");
        addTransaction(sqlite, "t1");
        sqlite.prepare("INSERT INTO budgets (id, amount, type, green, updatedAt) VALUES ('b1', 1, 0, 0, 1)").run();
        sqlite.prepare("INSERT INTO mainBudget (id, amount, type, green, updatedAt) VALUES ('m1', 1, 0, 0, 1)").run();
        addAccount(sqlite, "a1");

        expect(outbox(sqlite).map((row) => [row.tableName, row.localId])).toStrictEqual([
            ["categories", "c1"],
            ["transactions", "t1"],
            ["budgets", "b1"],
            ["mainBudget", "m1"],
            ["accounts", "a1"],
        ]);
    });

    it("fires the accounts triggers on insert, update, and hard delete", () => {
        addAccount(sqlite, "a1");
        enableSync(sqlite);

        sqlite.prepare("UPDATE accounts SET deletedAt = 5, updatedAt = 5").run();
        expect(outbox(sqlite).map((row) => [row.tableName, row.localId])).toStrictEqual([["accounts", "a1"]]);

        sqlite.prepare("DELETE FROM accounts WHERE id = 'a1'").run();
        expect(outbox(sqlite)).toStrictEqual([]);
    });

    it("coalesces repeated writes to one row, with a fresh seq each time", () => {
        addTransaction(sqlite, "t1");
        enableSync(sqlite);

        const seqs: number[] = [];
        for (const note of ["a", "b", "c"]) {
            sqlite.prepare("UPDATE transactions SET note = ?").run(note);
            const rows = outbox(sqlite);
            expect(rows).toHaveLength(1);
            seqs.push(itemAt(rows, 0).seq);
        }

        expect(itemAt(seqs, 0) < itemAt(seqs, 1) && itemAt(seqs, 1) < itemAt(seqs, 2)).toBeTruthy();
    });

    it("keeps accepting a setting while its queue entry is still waiting", () => {
        enableSync(sqlite);

        setMeta(sqlite, "showCents", "false");
        const first = itemAt(outbox(sqlite), 0).seq;
        setMeta(sqlite, "showCents", "true");

        expect(sqlite.prepare("SELECT value FROM appMeta WHERE key = 'showCents'").pluck().get()).toBe("true");
        const rows = outbox(sqlite);
        expect(rows).toHaveLength(1);
        expect(itemAt(rows, 0).seq > first).toBeTruthy();
    });

    it("stamps a setting's queue entry to the millisecond", () => {
        enableSync(sqlite);

        const before = Date.now();
        setMeta(sqlite, "showCents", "false");
        const after = Date.now();

        const stamp = sqlite.prepare("SELECT enqueuedAt FROM outbox WHERE localId = 'showCents'").pluck().get();
        expect(stamp).toBeGreaterThanOrEqual(before);
        expect(stamp).toBeLessThanOrEqual(after);
    });

    it("enqueues only the appMeta keys the allow-list names", () => {
        enableSync(sqlite);

        for (const key of Meta.syncedNames) {
            setMeta(sqlite, key, "x");
        }
        const deviceLocal = META_NAMES.filter((key) => !Meta.syncedNames.includes(key));
        for (const key of deviceLocal) {
            setMeta(sqlite, key, "x");
        }

        expect(outbox(sqlite).map((row) => row.localId)).toStrictEqual([...Meta.syncedNames]);
    });

    it("does not let a drain delete an edit made after it read", () => {
        addTransaction(sqlite, "t1");
        enableSync(sqlite);
        sqlite.prepare("UPDATE transactions SET note = 'first'").run();

        const drained = outbox(sqlite).map((row) => row.seq);
        sqlite.prepare("UPDATE transactions SET note = 'second'").run();
        sqlite.prepare(`DELETE FROM outbox WHERE seq IN (${drained.join(",")})`).run();

        expect(outbox(sqlite).map((row) => row.localId)).toStrictEqual(["t1"]);
    });

    it("never reissues a seq the drain has already seen", () => {
        addTransaction(sqlite, "t1");
        enableSync(sqlite);
        sqlite.prepare("UPDATE transactions SET note = 'first'").run();

        const drained = itemAt(outbox(sqlite), 0).seq;
        sqlite.prepare("DELETE FROM outbox").run();
        sqlite.prepare("UPDATE transactions SET note = 'second'").run();

        expect(itemAt(outbox(sqlite), 0).seq > drained).toBeTruthy();
    });

    it("survives the applier's upsert on a row that is already queued", () => {
        enableSync(sqlite);
        addCategory(sqlite, "c1");
        addTransaction(sqlite, "t1");
        const queued = outbox(sqlite);

        expect(() => applyPulledTransaction(sqlite, "t1", 99)).not.toThrow();

        const after = outbox(sqlite).find((row) => row.localId === "t1");
        expect(after?.seq).toBeGreaterThan(queued.find((row) => row.localId === "t1")?.seq ?? 0);
    });

    it("preserves the shipped triggers except for the calendar caches, the stamp's precision and the queue rule", () => {
        const shipped = new BetterSqlite3(":memory:");
        applyMigrations(shipped);
        const declared = declaredTriggers(shipped);
        delete declared.outbox_after_update_transactions;
        delete declared.outbox_after_update_transfers;
        const [allowList = "", syncGate = ""] = (declared.outbox_after_insert_appMeta ?? "").split(" AND (SELECT");
        expect(syncGate).not.toBe("");
        const shippedKeys = [...allowList.matchAll(QUOTED)].flatMap(([, key]) => (key === undefined ? [] : [key]));

        const built = new Map(
            outboxTriggers({
                ...SYNCED_SPECS,
                appMeta: { ...SYNCED_SPECS.appMeta, syncedIds: shippedKeys },
            }).map((trigger) => [trigger.name, trigger.sql])
        );

        const unstamped = (sql: string | undefined) =>
            sql?.replace(/(`new`\.`\w+`, ).+\);/, "$1STAMP);").replace(/\(?\(SELECT[^\n]+/, "QUEUES");
        expect(Object.keys(declared).length).toBeGreaterThan(0);
        expect(
            Object.fromEntries(Object.keys(declared).map((name) => [name, unstamped(built.get(name))]))
        ).toStrictEqual(Object.fromEntries(Object.entries(declared).map(([name, sql]) => [name, unstamped(sql)])));
    });

    it("puts back the triggers a table rebuild dropped", () => {
        sqlite.exec("ALTER TABLE tags RENAME TO old_tags");
        sqlite.exec("CREATE TABLE tags AS SELECT * FROM old_tags");
        sqlite.exec("DROP TABLE old_tags");
        enableSync(sqlite);
        sqlite.prepare("INSERT INTO tags (id, name, updatedAt) VALUES ('before', 'before', 1)").run();
        expect(outbox(sqlite)).toStrictEqual([]);

        ensureOutboxTriggers(testDatabase(sqlite), SYNCED_SPECS);
        sqlite.prepare("INSERT INTO tags (id, name, updatedAt) VALUES ('after', 'after', 1)").run();
        sqlite.prepare("UPDATE tags SET name = 'renamed' WHERE id = 'before'").run();

        expect(outbox(sqlite).map((row) => [row.tableName, row.localId])).toStrictEqual([
            ["tags", "after"],
            ["tags", "before"],
        ]);
    });

    it("gives a ledger in use the queue rule of this build, and keeps what it had queued", () => {
        const earlier = "(SELECT `value` FROM `appMeta` WHERE `key` = 'syncEnabled') = '1'";
        for (const { name, sql } of outboxTriggers(SYNCED_SPECS)) {
            sqlite.exec(`DROP TRIGGER ${name}`);
            sqlite.exec(sql.replace(/\(\(SELECT[^\n]+/, earlier));
        }
        setMeta(sqlite, "syncAccountSubject", "ana");
        setMeta(sqlite, "ledgerAdoption", "ana");
        enableSync(sqlite);
        addCategory(sqlite, "queued");
        setMeta(sqlite, "syncEnabled", "0");
        addCategory(sqlite, "missed");
        expect(outbox(sqlite).map((row) => row.localId)).toStrictEqual(["queued"]);

        ensureOutboxTriggers(testDatabase(sqlite), SYNCED_SPECS);
        addCategory(sqlite, "now");
        sqlite.prepare("UPDATE categories SET deletedAt = 2 WHERE id = 'missed'").run();
        setMeta(sqlite, "showCents", "false");

        expect(outbox(sqlite).map((row) => row.localId)).toStrictEqual(["queued", "now", "missed", "showCents"]);
    });

    it("follows the allow-list when it changes, and leaves every other trigger in place", () => {
        const rowids = () =>
            sqlite
                .prepare("SELECT rowid FROM sqlite_master WHERE type = 'trigger' AND tbl_name != 'appMeta'")
                .pluck()
                .all();
        const before = rowids();
        enableSync(sqlite);

        ensureOutboxTriggers(testDatabase(sqlite), {
            ...SYNCED_SPECS,
            appMeta: { ...SYNCED_SPECS.appMeta, syncedIds: ["showCents", "colorScheme"] },
        });
        setMeta(sqlite, "colorScheme", "dark");
        setMeta(sqlite, "haptics", "false");
        setMeta(sqlite, "showCents", "false");

        expect(outbox(sqlite).map((row) => row.localId)).toStrictEqual(["colorScheme", "showCents"]);
        expect(rowids()).toStrictEqual(before);
    });
});
