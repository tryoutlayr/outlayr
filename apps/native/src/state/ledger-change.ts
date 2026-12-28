import { TOMBSTONED_BUDGET } from "@outlayr/money/erase";
import { occurrenceFeeId, occurrenceId } from "@outlayr/money/occurrence";
import { getTableColumns, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { refreshLogoCandidate } from "@/data/logo-backfill-state";
import { restoreStamp } from "@/data/sync-engine-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "@/data/sync-tables";
import type { SyncedTable } from "@/data/sync-tables";
import { getTransactionById } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { newId } from "@/domain/ids";

import { undoSavedEntry } from "./saved-entry-undo";

class LedgerChangeError extends Schema.TaggedError<LedgerChangeError>()("LedgerChangeError", {
    cause: Schema.Defect(),
}) {}

const failed = (cause: unknown) => new LedgerChangeError({ cause });

type Stored = number | string | null;

type StoredRow = Record<string, Stored>;

interface Stamps {
    deletedAt: number | null;
    /** Only the tables whose rows can be restored have it. */
    restoredAt?: number | null;
    updatedAt: number;
}

/** What one write did to one row, in the columns it changed. `before` is null for a row it added. */
export interface RowChange {
    after: StoredRow;
    before: StoredRow | null;
    id: string;
    table: SyncedTable;
}

/** Settings have no tombstone, so a set of changes never carries them. */
const JOURNALED = SYNCED_TABLES.filter((table) => table !== "appMeta");

const journal = sql.identifier("ledgerJournal");

const triggerName = (event: "insert" | "update", table: SyncedTable) => sql.identifier(`journal_${event}_${table}`);

const literal = (text: string) => sql.raw(`'${text.replaceAll("'", "''")}'`);

/** One line per column keeps each value in the type it was stored in, which JSON would round. */
function firstImage(table: SyncedTable): SQL {
    const lines = Object.values(getTableColumns(SYNCED_SPECS[table].table)).map(
        ({ name }) => sql`(${literal(table)}, old.id, ${literal(name)}, old.${sql.identifier(name)})`
    );
    return sql`CREATE TEMP TRIGGER ${triggerName("update", table)} AFTER UPDATE ON ${sql.identifier(table)}
        WHEN NOT EXISTS (SELECT 1 FROM ${journal} WHERE tableName = ${literal(table)} AND localId = old.id)
        BEGIN
            INSERT INTO ${journal} (tableName, localId, name, value) VALUES ${sql.join(lines, sql`, `)};
        END`;
}

const added = (table: SyncedTable) =>
    sql`CREATE TEMP TRIGGER ${triggerName("insert", table)} AFTER INSERT ON ${sql.identifier(table)}
        BEGIN
            INSERT INTO ${journal} (tableName, localId, name, value) VALUES (${literal(table)}, new.id, NULL, NULL);
        END`;

function openJournal(db: Database) {
    // Emptied, never dropped: SQLite refuses to drop a table while any read on the connection is still open.
    db.run(sql`CREATE TEMP TABLE IF NOT EXISTS ${journal} (tableName, localId, name, value)`);
    db.run(sql`DELETE FROM ${journal}`);
    for (const table of JOURNALED) {
        db.run(added(table));
        db.run(firstImage(table));
    }
}

function rowIn(db: Database, table: SyncedTable, id: string) {
    return db.all<Stamps & StoredRow>(sql`SELECT * FROM ${sql.identifier(table)} WHERE id = ${id}`)[0] ?? null;
}

function closeJournal(db: Database): RowChange[] {
    for (const table of JOURNALED) {
        db.run(sql`DROP TRIGGER temp.${triggerName("insert", table)}`);
        db.run(sql`DROP TRIGGER temp.${triggerName("update", table)}`);
    }
    const lines = db.all<{ localId: string; name: string | null; tableName: SyncedTable; value: Stored }>(
        sql`SELECT * FROM ${journal} ORDER BY rowid`
    );
    const images = new Map<string, RowChange>();
    for (const { localId, name, tableName, value } of lines) {
        const key = `${tableName}/${localId}`;
        const image = images.get(key) ?? {
            after: {},
            before: name === null ? null : {},
            id: localId,
            table: tableName,
        };
        if (image.before !== null && name !== null) {
            image.before[name] = value;
        }
        images.set(key, image);
    }
    return [...images.values()].flatMap((image) => {
        if (image.before === null) {
            return [image];
        }
        const after: StoredRow = rowIn(db, image.table, image.id) ?? {};
        const changed = Object.entries(image.before).filter(
            ([name, value]) => name !== "updatedAt" && name !== "restoredAt" && after[name] !== value
        );
        const written = Object.fromEntries(changed.map(([name]) => [name, after[name] ?? null]));
        return changed.length === 0 ? [] : [{ ...image, after: written, before: Object.fromEntries(changed) }];
    });
}

/** Runs `body` as one write and says which rows it changed, so `undoLedgerChange` can take back exactly those. */
export const recordLedgerChange = <A, E, R>(db: Database, body: Effect.Effect<A, E, R>) =>
    transaction(
        db,
        Effect.gen(function* record() {
            yield* Effect.try({ catch: failed, try: () => openJournal(db) });
            const value = yield* body;
            const changes = yield* Effect.try({ catch: failed, try: () => closeJournal(db) });
            return { changes, value };
        }),
        failed
    );

const RETIRED_SCHEDULE = new Set(["recurringType", "reminderLeadDays"]);

/**
 * Deleting the charge that carries a schedule hands it to the next one. That one stays, with its fee: its id is that
 * charge's for good, so a tombstone there would skip the month. The restored charge comes back without the schedule.
 */
function handedOver(db: Database, changes: readonly RowChange[]) {
    const entries = changes.filter(({ table }) => table === "transactions");
    const kept = new Set<string>();
    const carriers = new Set<string>();
    for (const { before, id } of entries) {
        const row = before === null ? getTransactionById(db, id) : null;
        const from =
            row && entries.find((entry) => entry.before !== null && occurrenceId(entry.id, row.date) === row.id);
        if (from) {
            kept.add(id);
            carriers.add(from.id);
            kept.add(occurrenceFeeId(id));
        }
    }
    return { carriers, kept };
}

/** A deleted row of these never comes back under its own id: every device keeps the deletion. No row points at one. */
const COPIED: ReadonlySet<SyncedTable> = new Set(["budgets", "mainBudget", "savingsGoals"]);

/** A limit set since then is the newer wish, and there is room for only one. */
function limitTaken(db: Database, table: SyncedTable, categoryId: Stored) {
    if (table === "mainBudget") {
        return db.all(sql`SELECT id FROM mainBudget WHERE deletedAt IS NULL LIMIT 1`).length > 0;
    }
    return (
        table === "budgets" &&
        db.all(sql`SELECT id FROM budgets WHERE deletedAt IS NULL AND categoryId = ${categoryId} LIMIT 1`).length > 0
    );
}

function putCopy(db: Database, table: SyncedTable, row: StoredRow) {
    if (limitTaken(db, table, row.categoryId ?? null)) {
        return;
    }
    const columns = Object.keys(row).map((name) => sql.identifier(name));
    const values = Object.values(row).map((value) => sql`${value}`);
    db.run(
        sql`INSERT INTO ${sql.identifier(table)} (${sql.join(columns, sql`, `)}) VALUES (${sql.join(values, sql`, `)})`
    );
}

function putBack(db: Database, { after, before, id, table }: RowChange, now: Date, keepSchedule: boolean) {
    const current = rowIn(db, table, id);
    if (before === null || current === null) {
        return;
    }
    if (COPIED.has(table) && before.deletedAt === null && current.deletedAt !== null) {
        putCopy(db, table, { ...current, ...before, deletedAt: null, id: newId(), updatedAt: now.getTime() });
        return;
    }
    const values: StoredRow = Object.fromEntries(
        Object.entries(before).filter(
            ([name]) => current[name] === after[name] && (keepSchedule || !RETIRED_SCHEDULE.has(name))
        )
    );
    if (Object.keys(values).length === 0) {
        return;
    }
    const { deletedAt, restoredAt, updatedAt } = current;
    if (values.deletedAt === null && deletedAt !== null && restoredAt !== undefined) {
        const restored = restoredAt === null ? null : new Date(restoredAt);
        values.restoredAt = restoreStamp({ deletedAt: new Date(deletedAt), restoredAt: restored }, now).getTime();
    }
    // Past the write it undoes even when both land on the same millisecond, or a peer would keep the first.
    values.updatedAt = Math.max(now.getTime(), updatedAt + 1);
    const assignments = Object.entries(values).map(([name, value]) => sql`${sql.identifier(name)} = ${value}`);
    db.run(sql`UPDATE ${sql.identifier(table)} SET ${sql.join(assignments, sql`, `)} WHERE id = ${id}`);
}

function takeOut(db: Database, { id, table }: RowChange, now: Date) {
    const stamp = { deletedAt: now.getTime(), updatedAt: now.getTime() };
    const values = table === "budgets" ? { ...TOMBSTONED_BUDGET, green: 0, rollover: 0, ...stamp } : stamp;
    const assignments = Object.entries(values).map(([name, value]) => sql`${sql.identifier(name)} = ${value}`);
    db.run(
        sql`UPDATE ${sql.identifier(table)} SET ${sql.join(assignments, sql`, `)} WHERE id = ${id} AND deletedAt IS NULL`
    );
}

/** Columns something else changed since, such as an edit made on another device, are left alone. */
export const undoLedgerChange = Effect.fn("LedgerChange.undo")(function* undoLedgerChange(
    db: Database,
    changes: readonly RowChange[]
) {
    const now = yield* DateTime.nowAsDate;
    yield* transaction(
        db,
        Effect.gen(function* write() {
            const { carriers, kept } = yield* Effect.try({ catch: failed, try: () => handedOver(db, changes) });
            for (const change of changes) {
                if (change.before !== null) {
                    if (change.table === "transactions") {
                        yield* refreshLogoCandidate(db, change.id, now.getTime());
                    }
                    yield* Effect.try({
                        catch: failed,
                        try: () => putBack(db, change, now, !carriers.has(change.id)),
                    });
                } else if (change.table === "transactions") {
                    yield* kept.has(change.id) ? Effect.void : undoSavedEntry(db, change.id);
                } else {
                    yield* Effect.try({ catch: failed, try: () => takeOut(db, change, now) });
                }
            }
        }),
        failed
    );
});
