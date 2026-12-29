import { compareVersions, era } from "@outlayr/backend/confect/lib/syncOrder";
import type { Version } from "@outlayr/backend/confect/lib/syncOrder";
import type { LedgerCalendar } from "@outlayr/money/calendar";
import { ERASED_BY } from "@outlayr/money/erase";
import { occurrenceId, occurrenceRule, occurrenceSlot, readOccurrencePeriod } from "@outlayr/money/occurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import {
    and,
    notExists,
    asc,
    eq,
    exists,
    extractExtendedColumnType,
    getTableColumns,
    inArray,
    isNotNull,
    isNull,
    ne,
    or,
    sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { createInsertSchema } from "drizzle-orm/effect-schema";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import {
    budgets,
    installmentAllocations,
    installmentPlans,
    installments,
    mainBudget,
    occurrenceSlotSql,
    outbox,
    outsidePayments,
    savingsGoals,
    tags,
    transactions,
    transactionAttachments,
    transactionSplits,
    transactionTags,
    transfers,
} from "@/db/schema";
import { transaction } from "@/db/transaction";
import { usdAtEntryRate } from "@/domain/fee-purchase";
import { freeLimitOf } from "@/domain/sync-limit";
import type { SyncLimit } from "@/domain/sync-limit";
import { chunkRows } from "@/lib/chunk";
import type { CloudError } from "@/lib/cloud-error";

import { Meta } from "./app-meta-core";
import { restoreEntry, tombstone } from "./deletion-plan";
import { forgetTraces, isBroughtSince, noteErasedPhotos, unlessWiped } from "./erased-traces";
import type { WipeCheck } from "./erased-traces";
import { ledgerZoneOf } from "./ledger-zone";
import { legacyOccurrenceOwner, oneOff } from "./occurrence-guard";
import { needsUpload } from "./photo-sync-core";
import { getOrCreateDeviceId, getSyncCursor, isSyncEnabled, setSyncCursor } from "./sync-outbox-core";
import { SYNCED_SPECS, SYNCED_TABLES } from "./sync-tables";
import type { SyncedTable, SyncedTableSpec } from "./sync-tables";

const SyncCoreStage = Schema.Literals(["read", "write", "push", "pull", "foreignKeys", "transaction"]);

export class SyncCoreError extends Schema.TaggedError<SyncCoreError>()("SyncCoreError", {
    cause: Schema.Defect(),
    message: Schema.String,
    stage: SyncCoreStage,
}) {}

/** The server answered null: the account's session is gone, so this pass must change nothing. */
export class SyncSignedOut extends Schema.TaggedError<SyncSignedOut>()("SyncSignedOut", {}) {}

const failedAt = (stage: typeof SyncCoreStage.Type) => (cause: unknown) =>
    new SyncCoreError({ cause, message: `Sync ${stage} failed`, stage });

const rowSchemas = new Map<SyncedTable, Schema.Codec<unknown, unknown>>();

const finiteNumbers = (table: SQLiteTable) =>
    Object.fromEntries(
        Object.entries(getTableColumns(table))
            .filter(([, column]) => extractExtendedColumnType(column).type === "number")
            .map(([key]) => [key, () => Schema.Finite])
    );

const rowSchemaFor = (table: SyncedTable): Schema.Codec<unknown, unknown> => {
    const known = rowSchemas.get(table);
    if (known) {
        return known;
    }
    const synced: SQLiteTable = SYNCED_SPECS[table].table;
    const built = createInsertSchema(synced, finiteNumbers(synced));
    rowSchemas.set(table, built);
    return built;
};

const query = <A>(stage: typeof SyncCoreStage.Type, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: failedAt(stage), try: run });

/** Mirrors `PUSH_BATCH_LIMIT` in `packages/backend/confect/sync.ts`. */
export const PUSH_BATCH_LIMIT = 500;

/** Mirrors `PULL_PAGE_LIMIT` in `packages/backend/confect/sync.ts`. */
export const PULL_PAGE_LIMIT = 1000;

/** Chunked against SQLite's bound-variable limit; `outboxPending`'s lookups share it with `rowsById`. */
export const ID_CHUNK = 300;

// Tables an entry's delete or restore cascades into, so their subscribers refresh.
const ENTRY_CASCADE = [
    "transactions",
    "transfers",
    "installmentPlans",
    "installments",
    "outsidePayments",
    "installmentAllocations",
] as const satisfies readonly SyncedTable[];

/** No `Date`: `toWireFields` encodes `dates` to epoch ms, and a stray `Date` would come back as text. */
type WireValue = boolean | number | string | null;

type WireFields = Record<string, WireValue>;

export interface WireRow {
    deletedAt: number | null;
    fields: WireFields;
    localId: string;
    restoredAt?: number | null;
    table: SyncedTable;
    updatedAt: number;
}

export interface PulledRow extends WireRow {
    deviceId: string;
    seq: number;
}

export type PushFn = (args: {
    broughtAt?: number;
    deviceId: string;
    rows: WireRow[];
}) => Effect.Effect<{ accepted: number; skipped: number; nextSeq: number } | null, CloudError>;

/** The last erase of the account: when by the server's clock, and by this phone's, which takes another call. */
interface HeardErase {
    readonly at: number;
    readonly here: Effect.Effect<number, CloudError>;
}

export type PullFn = (args: {
    cursor: number;
    limit: number;
    tables?: readonly SyncedTable[];
}) => Effect.Effect<{ rows: PulledRow[]; cursor: number; erased?: HeardErase; hasMore: boolean } | null, CloudError>;

export type LocalValue = Date | WireValue;

type Row = Record<string, LocalValue>;
interface AnyWriter {
    insert: (table: SQLiteTable) => {
        values: (row: Row) => {
            onConflictDoUpdate: (config: { target: SQLiteColumn; set: Row }) => Promise<void>;
        };
    };
    select: () => {
        from: (table: SQLiteTable) => {
            where: (clause: SQL) => Promise<Row[]>;
        };
    };
}

function anyWriter(db: Database): AnyWriter {
    // SAFETY: drizzle's per-table generics share no type; only insert/select run, on tables from `SYNCED_SPECS`.
    return db as unknown as AnyWriter;
}

function toEpoch(value: LocalValue | undefined): number | null {
    return value instanceof Date ? value.getTime() : null;
}

function toWireValue(value: LocalValue | undefined): WireValue {
    return value instanceof Date ? value.getTime() : (value ?? null);
}

function toWireFields(spec: SyncedTableSpec, row: Row, unread = false): WireFields {
    return Object.fromEntries(
        spec.pushed
            .filter((name) => !unread || row[name] !== null || !spec.addedLater.includes(name))
            .map((name) => {
                const value = row[name];
                return [name, spec.dates.includes(name) ? toEpoch(value) : toWireValue(value)];
            })
    );
}

const isWireEpoch = Schema.is(Schema.Finite);
const isWireBoolean = Schema.is(Schema.Boolean);
const isWireString = Schema.is(Schema.String);

function toLocalDate(value: WireValue | undefined): Date | null {
    return isWireEpoch(value) ? new Date(value) : null;
}

function toLocalFields(spec: SyncedTableSpec, fields: WireFields): Row {
    const columns = getTableColumns(spec.table);
    return Object.fromEntries(
        spec.fields.map((name) => {
            const carried = Object.hasOwn(fields, name) && (fields[name] !== null || columns[name]?.notNull === false);
            const value = (carried ? fields[name] : spec.defaults[name]) ?? null;
            return [name, spec.dates.includes(name) ? toLocalDate(value) : value];
        })
    );
}

const rowsById = Effect.fn("SyncCore.rowsById")(function* rowsById(
    db: Database,
    table: SyncedTable,
    ids: readonly string[]
) {
    const spec = SYNCED_SPECS[table];
    const batches = yield* Effect.all(
        chunkRows(ids, ID_CHUNK).map((chunk) =>
            query("read", () =>
                anyWriter(db)
                    .select()
                    .from(spec.table)
                    .where(inArray(spec.id, [...chunk]))
            )
        ),
        { concurrency: "unbounded" }
    );
    const found = new Map<string, Row>();
    for (const rows of batches) {
        for (const row of rows) {
            found.set(String(row[spec.id.name]), row);
        }
    }
    return found;
});

function groupByTable<T extends { tableName: string; localId: string }>(entries: readonly T[]): Map<SyncedTable, T[]> {
    const grouped = new Map<SyncedTable, T[]>();
    for (const entry of entries) {
        // SAFETY: checked against `SYNCED_SPECS` on the next line.
        const table = entry.tableName as SyncedTable;
        if (!Object.hasOwn(SYNCED_SPECS, table)) {
            continue;
        }
        const bucket = grouped.get(table) ?? [];
        bucket.push(entry);
        grouped.set(table, bucket);
    }
    return grouped;
}

/**
 * Only rows of the pulled page can ask whether this device still owes them a push, so their queue entries are read
 * back through the `(tableName, localId)` index instead of copying the whole outbox inside every page's batch.
 */
const outboxPending = Effect.fn("SyncCore.outboxPending")(function* outboxPending(
    db: Database,
    grouped: ReadonlyMap<SyncedTable, PulledRow[]>
) {
    const batches = yield* Effect.all(
        [...grouped].flatMap(([table, rows]) =>
            chunkRows([...new Set(rows.map((row) => row.localId))], ID_CHUNK).map((chunk) =>
                query("read", () =>
                    db
                        .select({ localId: outbox.localId })
                        .from(outbox)
                        .where(and(eq(outbox.tableName, table), inArray(outbox.localId, chunk)))
                ).pipe(Effect.map((entries) => entries.map((entry) => `${table}\0${entry.localId}`)))
            )
        ),
        { concurrency: "unbounded" }
    );
    return new Set(batches.flat());
});

interface PushAttempt {
    readonly accepted: boolean;
    readonly held: SyncLimit | null;
}

/**
 * A free plan over its cap refuses the whole batch server side, so its rows stay queued and the pass must not look
 * like a transient failure that a retry loop can spin on.
 */
/** This device kept more than the rows about what was erased. One new to the account has nothing of it. */
const heardOfErase = Effect.fn("SyncCore.heardOfErase")(function* heardOfErase(
    db: Database,
    { at, here }: HeardErase,
    hadLedger: boolean
) {
    const isNews = Meta.get(db, "erasedSeen").pipe(
        Effect.map((seen) => at > seen),
        Effect.mapError(failedAt("read"))
    );
    if (!(yield* isNews)) {
        return;
    }
    const until = yield* here.pipe(Effect.mapError(failedAt("pull")));
    yield* transaction(
        db,
        Effect.gen(function* heard() {
            if (yield* isNews) {
                yield* Meta.set(db, "erasedSeen", at);
                if (hadLedger && !(yield* isBroughtSince(db, until))) {
                    yield* forgetTraces(db, until);
                }
                yield* Meta.set(db, "erasedHere", until);
            }
        }),
        failedAt("transaction")
    ).pipe(Effect.mapError(failedAt("write")));
});

const pushAttempt = (push: PushFn, args: Parameters<PushFn>[0]) =>
    push(args).pipe(
        Effect.map((answer): PushAttempt => ({ accepted: answer !== null, held: null })),
        Effect.catchTags({
            CloudError: (error): Effect.Effect<PushAttempt, CloudError> => {
                const limit = freeLimitOf(error.cause);
                return limit === null ? Effect.fail(error) : Effect.succeed({ accepted: false, held: limit });
            },
        })
    );

/**
 * Clears queue entries by `seq`, never by `(table, localId)`: an edit that lands mid-push re-queues the row
 * under a new seq, and deleting by identity would drop it.
 */
export const drainOutbox = Effect.fn("SyncCore.drainOutbox")(function* drainOutbox(db: Database, push: PushFn) {
    if (!(yield* isSyncEnabled(db))) {
        return 0;
    }
    const deviceId = yield* getOrCreateDeviceId(db);
    const broughtAt = yield* Meta.get(db, "broughtAt").pipe(Effect.mapError(failedAt("read")));
    const unread = (yield* Meta.get(db, "syncReread").pipe(Effect.mapError(failedAt("read"))))?.split(",") ?? [];
    let held = yield* Meta.get(db, "syncHeldByLimit").pipe(Effect.mapError(failedAt("read")));
    let pushed = 0;

    // Each pass reads the outbox left behind by the previous pass's push and delete, so the batches cannot overlap.
    for (;;) {
        const queued = yield* query("read", () =>
            db.select().from(outbox).orderBy(asc(outbox.seq)).limit(PUSH_BATCH_LIMIT)
        );
        if (queued.length === 0) {
            return pushed;
        }

        const grouped = groupByTable(queued);
        const loaded = new Map<SyncedTable, Map<string, Row>>(
            yield* Effect.all(
                [...grouped].map(([table, entries]) =>
                    rowsById(
                        db,
                        table,
                        entries.map((entry) => entry.localId)
                    ).pipe(Effect.map((found) => [table, found] as const))
                ),
                { concurrency: "unbounded" }
            )
        );

        const rows: WireRow[] = [];
        for (const entry of queued) {
            // SAFETY: an unknown table misses `loaded`, which `groupByTable` keyed by `SYNCED_SPECS` names.
            const table = entry.tableName as SyncedTable;
            const row = loaded.get(table)?.get(entry.localId);
            if (!row) {
                continue;
            }
            const spec = SYNCED_SPECS[table];
            const restoredAt = toEpoch(row.restoredAt);
            rows.push({
                deletedAt: toEpoch(row.deletedAt),
                fields: toWireFields(spec, row, unread.includes(table)),
                localId: entry.localId,
                ...(restoredAt !== null && { restoredAt }),
                table,
                updatedAt: toEpoch(row.updatedAt) ?? 0,
            });
        }

        if (rows.length > 0) {
            const attempt = yield* pushAttempt(push, {
                deviceId,
                rows,
                ...(broughtAt !== null && { broughtAt }),
            }).pipe(Effect.mapError(failedAt("push")));
            // The server rolled the batch back, so every queued row stays where it is until the next accepted push.
            if (attempt.held !== null) {
                // An appMeta write wakes the engine while rows wait, so rewriting the same limit would retry forever.
                if (held !== attempt.held) {
                    yield* Meta.set(db, "syncHeldByLimit", attempt.held).pipe(Effect.mapError(failedAt("write")));
                }
                // The refusal proves the session is alive, so a stale sign-out flag must not mask the limit.
                if (yield* Meta.get(db, "syncSignedOut").pipe(Effect.mapError(failedAt("read")))) {
                    yield* Meta.set(db, "syncSignedOut", false).pipe(Effect.mapError(failedAt("write")));
                }
                return pushed;
            }
            // Before the delete loop: a dead session must leave every queued row where it is.
            if (!attempt.accepted) {
                return yield* new SyncSignedOut();
            }
            if (held !== null) {
                yield* Meta.remove(db, ["syncHeldByLimit"]).pipe(Effect.mapError(failedAt("write")));
                held = null;
            }
            pushed += rows.length;
        }

        // Chunking only exists to stay under SQLite's bound-parameter limit, and one connection serialises writers
        // anyway, so overlapping these deletes buys contention rather than parallelism.
        for (const chunk of chunkRows(
            queued.map((entry) => entry.seq),
            ID_CHUNK
        )) {
            yield* query("write", () => db.delete(outbox).where(inArray(outbox.seq, chunk)));
        }

        // Read again each time: the switch can move while a batch is out, and what is left stays queued.
        if (queued.length < PUSH_BATCH_LIMIT || !(yield* isSyncEnabled(db))) {
            return pushed;
        }
    }
});

/** Just past the tombstone's era when this clock lags the deleter's, so a restore beats the delete it undoes. */
export function restoreStamp(row: { deletedAt: Date | null; restoredAt: Date | null }, now: Date): Date {
    const lifted = era({ deletedAt: toEpoch(row.deletedAt), restoredAt: toEpoch(row.restoredAt) });
    return new Date(Math.max(now.getTime(), lifted + 1));
}

export function incomingWinsLocally(incoming: Version, local: Version | null, localIsPending: boolean): boolean {
    if (local === null) {
        return true;
    }
    // SQLite has no writer deviceId, so an unsent tie is kept and `pulledRowFate` re-reads it after the push.
    const order = compareVersions(incoming, local);
    return order === 0 ? !localIsPending : order > 0;
}

/**
 * A row kept only because this device's own write is unsent may still win at the server, and the device clears its
 * outbox once the push lands, so the cursor stops short of it and the pull after that push reads it again.
 */
export function pulledRowFate(
    incoming: Version,
    local: Version | null,
    localIsPending: boolean
): "apply" | "keep" | "reread" {
    if (incomingWinsLocally(incoming, local, localIsPending)) {
        return "apply";
    }
    const outranksServerSide = local !== null && compareVersions(incoming, local) < 0;
    return localIsPending && !outranksServerSide ? "reread" : "keep";
}

/** Breaks R3 ties on the id (no local `deviceId`); both devices hold the same pair and pick the same survivor. */
function keepsTheSlot(
    incoming: { updatedAt: number; localId: string },
    rival: { updatedAt: number; id: string }
): boolean {
    if (incoming.updatedAt !== rival.updatedAt) {
        return incoming.updatedAt > rival.updatedAt;
    }
    return incoming.localId > rival.id;
}

export interface ApplyResult {
    applied: number;
    /** Where the cursor stopped short of the page, so a later page of the same walk must not move it past. */
    heldAt?: number;
    tables: SyncedTable[];
}

const nothingApplied = (): ApplyResult => ({ applied: 0, tables: [] });

/** A meta key this build no longer syncs is not applied, or a peer could reverse this device's choice. */
function isReplicated(row: PulledRow): boolean {
    if (!Object.hasOwn(SYNCED_SPECS, row.table)) {
        return false;
    }
    const { syncedIds } = SYNCED_SPECS[row.table];
    return syncedIds === undefined || syncedIds.includes(row.localId);
}

const isMetaText = Schema.is(Schema.NullOr(Schema.String));

function holdsCorruptMeta(row: PulledRow): boolean {
    if (row.table !== "appMeta") {
        return false;
    }
    const value = row.fields.value ?? null;
    return !(isMetaText(value) && Meta.check(row.localId, value));
}

function reminderLeads(winners: readonly PulledRow[], localEntries: ReadonlyMap<string, Row> | undefined) {
    const carriedLeads = new Map<string, number>();
    const retiring = winners.filter(
        (row) => row.table === "transactions" && (row.deletedAt !== null || row.fields.recurringType === 0)
    );
    if (retiring.length > 0) {
        const transactionWinners = winners.filter((row) => row.table === "transactions");
        for (const carrier of retiring) {
            const local = localEntries?.get(carrier.localId);
            const lead = local?.reminderLeadDays;
            if (local === undefined || local.deletedAt != null || local.recurringType === 0 || !isWireEpoch(lead)) {
                continue;
            }
            for (const successor of transactionWinners) {
                const { date, recurringType } = successor.fields;
                if (
                    successor.deletedAt === null &&
                    isWireEpoch(recurringType) &&
                    recurringType > 0 &&
                    isWireEpoch(date) &&
                    successor.localId === occurrenceId(carrier.localId, DateTime.toDate(DateTime.makeUnsafe(date)))
                ) {
                    carriedLeads.set(successor.localId, lead);
                }
            }
        }
    }
    return carriedLeads;
}

/** No row will name these files any more, so they are written down before the tombstones land. */
const notePhotosOf = Effect.fn("SyncCore.notePhotosOf")(function* notePhotosOf(
    db: Database,
    winners: readonly PulledRow[],
    existing: ReadonlyMap<SyncedTable, ReadonlyMap<string, Row>>
) {
    const erased = winners.filter((row) => row.deviceId === ERASED_BY);
    yield* noteErasedPhotos(
        db,
        erased.map((row) => existing.get(row.table)?.get(row.localId)?.imageUri)
    ).pipe(Effect.mapError(failedAt("write")));
});

export const writePulledRows = Effect.fn("SyncCore.writePulledRows")(function* writePulledRows(
    db: Database,
    page: { rows: readonly PulledRow[]; cursor: number },
    now: Date,
    keepCursor: boolean
) {
    const touched = new Set<SyncedTable>();

    const replicated = page.rows.filter(isReplicated);
    const corrupt = replicated.filter(holdsCorruptMeta);
    if (corrupt.length > 0) {
        const keys = corrupt.map((row) => row.localId);
        yield* Effect.logWarning("[outlayr] app meta: pulled corrupt values skipped", { keys });
    }
    const usable = replicated.filter((row) => !corrupt.includes(row));

    const byTable = new Map<SyncedTable, PulledRow[]>();
    for (const row of usable) {
        const bucket = byTable.get(row.table) ?? [];
        bucket.push(row);
        byTable.set(row.table, bucket);
    }
    const pending = yield* outboxPending(db, byTable);

    const existing = new Map<SyncedTable, Map<string, Row>>(
        yield* Effect.all(
            [...byTable].map(([table, rows]) =>
                rowsById(
                    db,
                    table,
                    rows.map((row) => row.localId)
                ).pipe(Effect.map((found) => [table, found] as const))
            ),
            { concurrency: "unbounded" }
        )
    );

    const winners: PulledRow[] = [];
    let { cursor } = page;
    for (const row of usable) {
        const local = existing.get(row.table)?.get(row.localId);
        // A zero date marks a goal this device could not store, never a delete the reader made.
        const unstorable = row.table === "savingsGoals" && toEpoch(local?.targetDate) === 0;
        const localVersion =
            local === undefined || unstorable
                ? null
                : {
                      deletedAt: toEpoch(local.deletedAt),
                      restoredAt: toEpoch(local.restoredAt),
                      updatedAt: toEpoch(local.updatedAt) ?? 0,
                  };
        const fate = pulledRowFate(row, localVersion, pending.has(`${row.table}\0${row.localId}`));
        if (fate === "apply") {
            winners.push(row);
        } else if (fate === "reread") {
            cursor = Math.min(cursor, row.seq - 1);
        }
    }

    yield* notePhotosOf(db, winners, existing);
    const carriedLeads = reminderLeads(winners, existing.get("transactions"));
    let calendar: LedgerCalendar | null | undefined;
    const replicatedVerbatim: PulledRow[] = [];
    const corrected = new Set<string>();
    const purchases = new Set<string>();
    let applied = 0;
    // A new occurrence must compete with the edited or released slot, never its stale local copy.
    const localCharges = existing.get("transactions");
    const isNewCharge = (row: PulledRow) =>
        row.table === "transactions" && row.fields.occurrencePeriod != null && !localCharges?.has(row.localId);
    if (
        winners.some(
            (row) => row.table === "transactions" && localCharges?.get(row.localId)?.occurrencePeriod != null
        ) &&
        winners.some(isNewCharge)
    ) {
        winners.sort((a, b) => Number(isNewCharge(a)) - Number(isNewCharge(b)));
    }
    // R3 resolution inside writeRow reads the budgets an earlier winner left live, so the winners must be
    // written one at a time.
    for (const row of winners) {
        const local = existing.get(row.table)?.get(row.localId);
        const dated = row.table === "transactions" || row.table === "transfers";
        if (dated && calendar === undefined) {
            const zone = yield* ledgerZoneOf(db).pipe(Effect.mapError(failedAt("read")));
            calendar = zone.timeZone === null ? null : zonedCalendar(zone).calendar;
        }
        const resolved =
            row.table === "transactions"
                ? yield* resolveOccurrence(db, row, local, now, corrected, carriedLeads, purchases)
                : row;
        const outcome = isDatelessGoal(row)
            ? yield* leaveOutGoal(db, row, local)
            : yield* writeRow(db, resolved, local, now, dated ? calendar : null, carriedLeads.get(row.localId));
        if (outcome === "unchanged") {
            continue;
        }
        if (row.table === "appMeta" && row.localId === "homeTimeZone" && row.fields.value !== local?.value) {
            yield* Meta.remove(db, ["dayZone"]).pipe(Effect.mapError(failedAt("write")));
        }
        // An R3 rewrite is not what the server holds, so it stays queued and pushes the correction.
        if (outcome === "verbatim") {
            replicatedVerbatim.push(row);
        }
        applied += 1;
        touched.add(row.table);
    }

    // Cleared in the same transaction, so a pulled row is never queued to echo back to the server.
    const cleared = groupByTable(
        replicatedVerbatim
            .filter((row) => row.table !== "transactions" || !corrected.has(row.localId))
            .map((row) => ({
                localId: row.localId,
                tableName: row.table,
            }))
    );
    for (const [table, entries] of cleared) {
        for (const chunk of chunkRows(
            entries.map((entry) => entry.localId),
            ID_CHUNK
        )) {
            yield* query("write", () =>
                db.delete(outbox).where(and(eq(outbox.tableName, table), inArray(outbox.localId, chunk)))
            );
        }
    }

    // After the outbox clear, so these tombstones stay queued and reach the other device.
    yield* reconcileDuplicates(db, winners, purchases, corrected, touched, now);
    if (yield* reconcileMainBudget(db, now)) {
        touched.add("mainBudget");
    }

    if (!keepCursor) {
        yield* setSyncCursor(db, cursor);
    }
    return { applied, tables: [...touched], ...(cursor < page.cursor && { heldAt: cursor }) };
});

/**
 * `budgets.categoryId` is UNIQUE locally but not on the server, so R3 resolves at the write: both devices
 * tombstone the same loser, and R1 converges the account on one live budget per category.
 */
const resolveBudgetCategory = Effect.fn("SyncCore.resolveBudgetCategory")(function* resolveBudgetCategory(
    db: Database,
    row: PulledRow,
    now: Date
) {
    const { categoryId } = row.fields;
    if (row.deletedAt !== null || !isWireString(categoryId)) {
        return false;
    }

    const rivals = yield* query("read", () =>
        db
            .select({ id: budgets.id, updatedAt: budgets.updatedAt })
            .from(budgets)
            .where(and(eq(budgets.categoryId, categoryId), isNull(budgets.deletedAt)))
    );

    let incomingLoses = false;
    for (const rival of rivals) {
        if (rival.id === row.localId) {
            continue;
        }
        if (keepsTheSlot(row, { id: rival.id, updatedAt: rival.updatedAt.getTime() })) {
            yield* query("write", () =>
                db
                    .update(budgets)
                    .set({ categoryId: null, deletedAt: now, updatedAt: now })
                    .where(eq(budgets.id, rival.id))
            );
        } else {
            incomingLoses = true;
        }
    }
    return incomingLoses;
});

const resolveTagLink = Effect.fn("SyncCore.resolveTagLink")(function* resolveTagLink(
    db: Database,
    row: PulledRow,
    now: Date
) {
    const { tagId, transactionId } = row.fields;
    if (row.deletedAt !== null || !(isWireString(tagId) && isWireString(transactionId))) {
        return false;
    }

    const rivals = yield* query("read", () =>
        db
            .select({ id: transactionTags.id, updatedAt: transactionTags.updatedAt })
            .from(transactionTags)
            .where(
                and(
                    eq(transactionTags.transactionId, transactionId),
                    eq(transactionTags.tagId, tagId),
                    isNull(transactionTags.deletedAt)
                )
            )
    );

    let incomingLoses = false;
    for (const rival of rivals) {
        if (rival.id === row.localId) {
            continue;
        }
        if (keepsTheSlot(row, { id: rival.id, updatedAt: rival.updatedAt.getTime() })) {
            yield* query("write", () =>
                db
                    .update(transactionTags)
                    .set({ deletedAt: now, updatedAt: now })
                    .where(eq(transactionTags.id, rival.id))
            );
        } else {
            incomingLoses = true;
        }
    }
    return incomingLoses;
});

function retiresSchedule(values: Row): boolean {
    return values.deletedAt != null || values.recurringType === 0;
}

function changesNothing(local: Row | undefined, values: Row): boolean {
    return (
        local !== undefined &&
        Object.entries(values).every(([name, value]) => Object.is(toWireValue(value), toWireValue(local[name])))
    );
}

const occurrenceRival = Effect.fn("SyncCore.occurrenceRival")(function* occurrenceRival(
    db: Database,
    row: PulledRow,
    isInsert: boolean
) {
    const {
        date,
        recurringType,
        recurringAnchorDay,
        recurringCoefficient,
        occurrencePeriod,
        amount,
        currency,
        income,
        recurringEndDate,
    } = row.fields;
    if (isWireString(occurrencePeriod)) {
        const [owner] = yield* query("read", () =>
            db
                .select()
                .from(transactions)
                .where(
                    and(
                        isNotNull(transactions.occurrencePeriod),
                        eq(occurrenceSlotSql(transactions.occurrencePeriod), occurrenceSlot(occurrencePeriod))
                    )
                )
        );
        if (owner !== undefined) {
            return owner.id === row.localId ? null : owner;
        }
    }
    if (
        isInsert &&
        row.deletedAt === null &&
        row.fields.onceRecurring === true &&
        isWireEpoch(amount) &&
        (isWireString(currency) || currency === null) &&
        isWireBoolean(income) &&
        isWireEpoch(date) &&
        isWireEpoch(recurringType) &&
        isWireEpoch(recurringAnchorDay) &&
        isWireEpoch(recurringCoefficient)
    ) {
        const id = yield* query("read", () =>
            legacyOccurrenceOwner(db, {
                amount,
                currency,
                income,
                recurringEndDate: toLocalDate(recurringEndDate ?? null),
                date: DateTime.toDate(DateTime.makeUnsafe(date)),
                id: row.localId,
                occurrencePeriod: isWireString(occurrencePeriod) ? occurrencePeriod : null,
                recurringAnchorDay,
                recurringCoefficient,
                recurringType,
            })
        );
        if (id !== null) {
            const [owner] = yield* query("read", () => db.select().from(transactions).where(eq(transactions.id, id)));
            return owner ?? null;
        }
    }
    return null;
});

function changedSinceGeneration(period: WireValue | undefined, updatedAt: number, date: WireValue | undefined) {
    const generated = isWireString(period) ? readOccurrencePeriod(period) : null;
    return generated !== null && (updatedAt !== generated.created || date !== generated.date);
}

function occurrenceEdited(row: WireRow, other: WireRow) {
    if (row.restoredAt != null || changedSinceGeneration(row.fields.occurrencePeriod, row.updatedAt, row.fields.date)) {
        return true;
    }
    // An edit can share the creation stamp, and legacy rows have no stamp to compare.
    return SYNCED_SPECS.transactions.pushed.some(
        (name) =>
            !["date", "day", "month", "occurrencePeriod", "feeForId", "amountUsd", "exchangeRate"].includes(name) &&
            (row.fields[name] ?? null) !== (other.fields[name] ?? null)
    );
}

function changedSchedule(fields: WireFields) {
    const {
        occurrencePeriod,
        date,
        recurringType,
        recurringCoefficient,
        recurringAnchorDay,
        recurringEndDate,
        amount,
        currency,
        income,
    } = fields;
    const generated = isWireString(occurrencePeriod) ? readOccurrencePeriod(occurrencePeriod) : null;
    if (
        !generated ||
        !isWireEpoch(recurringType) ||
        recurringType === 0 ||
        !isWireEpoch(recurringCoefficient) ||
        !isWireEpoch(amount) ||
        !isWireBoolean(income)
    ) {
        return false;
    }
    return (
        date !== generated.date ||
        recurringAnchorDay !== generated.anchor ||
        occurrenceRule({
            recurringType,
            recurringCoefficient,
            recurringAnchorDay: generated.anchor ?? null,
            recurringEndDate: isWireEpoch(recurringEndDate) ? recurringEndDate : null,
            amount,
            currency: isWireString(currency) ? currency : null,
            income,
        }) !== generated.rule
    );
}

const hasExtras = Effect.fn("SyncCore.hasExtras")(function* hasExtras(db: Database, id: string) {
    for (const table of [transactionSplits, transactionAttachments]) {
        const [link] = yield* query("read", () =>
            db
                .select({ id: table.id })
                .from(table)
                .where(and(eq(table.transactionId, id), isNull(table.deletedAt)))
                .limit(1)
        );
        if (link) {
            return true;
        }
    }
    // A tag deleted on a peer leaves offline links live, and those are not the user keeping the charge.
    const [tagged] = yield* query("read", () =>
        db
            .select({ id: transactionTags.id })
            .from(transactionTags)
            .where(
                and(
                    eq(transactionTags.transactionId, id),
                    isNull(transactionTags.deletedAt),
                    notExists(
                        db
                            .select({ id: tags.id })
                            .from(tags)
                            .where(and(eq(tags.id, transactionTags.tagId), isNotNull(tags.deletedAt)))
                    )
                )
            )
            .limit(1)
    );
    return tagged !== undefined;
});

function purchaseId(charge: WireRow) {
    return isWireString(charge.fields.feeForId) ? charge.fields.feeForId : charge.localId;
}

function compareOccurrences(row: WireRow, rival: WireRow) {
    const carries = (charge: WireRow) =>
        charge.deletedAt === null && charge.fields.occurrencePeriod != null && charge.fields.recurringType !== 0;
    const bothCarry = carries(row) && carries(rival);
    // Preserve a changed schedule over the original. Equal claims still resolve identically on either device.
    const edited = bothCarry && changedSchedule(row.fields);
    const preferEdit = bothCarry && edited !== changedSchedule(rival.fields);
    // A user deletion keeps the slot. Fees break ties on the purchase id.
    const wins =
        (row.deletedAt === null) === (rival.deletedAt === null)
            ? purchaseId(row) < purchaseId(rival)
            : row.deletedAt !== null;
    return { bothCarry, preferEdit, incomingWins: preferEdit ? edited : wins };
}

const recoverOfflineEdit = Effect.fn("SyncCore.recoverOfflineEdit")(function* recoverOfflineEdit(
    db: Database,
    row: PulledRow,
    local: Row,
    now: Date
) {
    // Only undo a stale duplicate correction. A user deleting a restored duplicate still wins under R1.
    if (row.restoredAt == null && local.deletedAt == null) {
        const fields = toWireFields(SYNCED_SPECS.transactions, local);
        const updatedAt = toEpoch(local.updatedAt) ?? 0;
        if (
            fields.date !== row.fields.date ||
            occurrenceEdited({ ...row, fields, updatedAt, restoredAt: toEpoch(local.restoredAt) }, row) ||
            (yield* hasExtras(db, row.localId))
        ) {
            const restoredAt = Math.max(now.getTime(), era(row) + 1, updatedAt + 1);
            return {
                ...row,
                // The winner may be on the next page. Keep the slot until it arrives to settle the schedule.
                fields: { ...row.fields, ...fields },
                deletedAt: null,
                restoredAt,
                updatedAt: restoredAt,
            };
        }
    }
    return null;
});

const resolveOccurrence = Effect.fn("SyncCore.resolveOccurrence")(function* resolveOccurrence(
    db: Database,
    row: PulledRow,
    local: Row | undefined,
    now: Date,
    corrected: Set<string>,
    carriedLeads: Map<string, number>,
    purchases: Set<string>
) {
    if (local && row.deletedAt !== null && row.fields.occurrencePeriod === `duplicate/${row.localId}`) {
        const recovered = yield* recoverOfflineEdit(db, row, local, now);
        if (recovered) {
            corrected.add(row.localId);
            purchases.add(purchaseId(recovered));
            return recovered;
        }
    }
    if (local?.occurrencePeriod != null && row.fields.occurrencePeriod === null) {
        purchases.add(row.localId);
    }
    if (local && local.occurrencePeriod === row.fields.occurrencePeriod) {
        return row;
    }
    const owner = yield* occurrenceRival(db, row, local === undefined);
    if (!owner) {
        return row;
    }
    const rival = {
        localId: owner.id,
        table: row.table,
        fields: toWireFields(SYNCED_SPECS.transactions, owner),
        updatedAt: owner.updatedAt.getTime(),
        deletedAt: toEpoch(owner.deletedAt),
        restoredAt: toEpoch(owner.restoredAt),
    };
    const { bothCarry, preferEdit, incomingWins } = compareOccurrences(row, rival);
    const loser = incomingWins ? rival : row;
    const winner = incomingWins ? row : rival;
    const keep =
        loser.deletedAt === null &&
        (preferEdit || occurrenceEdited(loser, winner) || (yield* hasExtras(db, loser.localId)));
    if (keep && (loser.fields.occurrencePeriod == null || winner.fields.occurrencePeriod == null)) {
        return row;
    }
    // A settled winner may already have handed the chain forward. Releasing an unchanged carrier would fork it.
    const retire =
        keep &&
        loser.fields.recurringType !== 0 &&
        winner.deletedAt === null &&
        (bothCarry || !changedSchedule(loser.fields));
    const updatedAt = Math.max(now.getTime(), loser.updatedAt + 1);
    const deletedAt = keep ? null : (loser.deletedAt ?? updatedAt);
    const occurrencePeriod = !keep && loser.deletedAt === null ? `duplicate/${loser.localId}` : null;
    corrected.add(loser.localId);
    purchases.add(purchaseId(loser));
    if (!incomingWins) {
        return { ...row, fields: { ...row.fields, ...(retire && oneOff), occurrencePeriod }, deletedAt, updatedAt };
    }
    if (
        (!keep || retire) &&
        owner.reminderLeadDays !== null &&
        row.deletedAt === null &&
        row.fields.recurringType !== 0
    ) {
        carriedLeads.set(row.localId, owner.reminderLeadDays);
    }
    yield* query("write", () =>
        db
            .update(transactions)
            .set({
                ...(retire && oneOff),
                occurrencePeriod,
                deletedAt: toLocalDate(deletedAt),
                updatedAt: DateTime.toDate(DateTime.makeUnsafe(updatedAt)),
                reminderLeadDays: deletedAt === null && !retire ? owner.reminderLeadDays : null,
            })
            .where(eq(transactions.id, owner.id))
    );
    return row;
});

// Adds every purchase a pulled row could decide, resolving plans and fees to the purchase that owns them.
const pulledPurchases = Effect.fn("SyncCore.pulledPurchases")(function* pulledPurchases(
    db: Database,
    rows: readonly PulledRow[],
    purchases: Set<string>
) {
    const plans = new Set<string>();
    for (const row of rows) {
        if (isWireString(row.fields.planId)) {
            plans.add(row.fields.planId);
        }
        const { transactionId, splitForId, feeForId, occurrencePeriod } = row.fields;
        if (
            row.table === "transactions" &&
            (occurrencePeriod === `duplicate/${row.localId}` || (row.restoredAt != null && occurrencePeriod == null))
        ) {
            purchases.add(purchaseId(row));
        }
        for (const id of [transactionId, splitForId, feeForId]) {
            if (isWireString(id)) {
                purchases.add(id);
            }
        }
    }
    for (const ids of chunkRows([...plans], ID_CHUNK)) {
        const orders = yield* query("read", () =>
            db
                .select({ id: installmentPlans.transactionId })
                .from(installmentPlans)
                .where(inArray(installmentPlans.id, ids))
        );
        for (const order of orders) {
            purchases.add(order.id);
        }
    }
    // A late tag can land on a generated fee, so judge the fee's purchase, which owns the pair.
    for (const ids of chunkRows([...purchases], ID_CHUNK)) {
        const fees = yield* query("read", () =>
            db
                .select({ id: transactions.id, purchase: transactions.feeForId })
                .from(transactions)
                .where(and(inArray(transactions.id, ids), isNotNull(transactions.feeForId)))
        );
        for (const fee of fees) {
            purchases.delete(fee.id);
            if (fee.purchase !== null) {
                purchases.add(fee.purchase);
            }
        }
    }
});

// A fee or a link may arrive before its purchase, on a later page, or after a peer corrected the purchase.
const reconcileDuplicates = Effect.fn("SyncCore.reconcileDuplicates")(function* reconcileDuplicates(
    db: Database,
    rows: readonly PulledRow[],
    purchases: Set<string>,
    corrected: Set<string>,
    touched: Set<SyncedTable>,
    now: Date
) {
    yield* pulledPurchases(db, rows, purchases);
    for (const ids of chunkRows([...purchases], ID_CHUNK)) {
        const synthetic = and(
            isNotNull(transactions.deletedAt),
            sql`${transactions.occurrencePeriod} = ('duplicate/' || ${transactions.id})`
        );
        const feeParents = db
            .select({ id: transactions.feeForId })
            .from(transactions)
            .where(and(inArray(transactions.feeForId, ids), synthetic));
        const parents = yield* query("read", () =>
            db
                .select()
                .from(transactions)
                .where(or(and(inArray(transactions.id, ids), synthetic), inArray(transactions.id, feeParents)))
        );

        for (const parent of parents) {
            const { id, deletedAt, occurrencePeriod } = parent;
            const duplicate = deletedAt !== null && occurrencePeriod === `duplicate/${id}`;
            if (
                !duplicate &&
                (deletedAt !== null ||
                    (occurrencePeriod !== null && !changedSchedule(toWireFields(SYNCED_SPECS.transactions, parent))))
            ) {
                continue;
            }
            const fees = yield* query("read", () =>
                db.select().from(transactions).where(eq(transactions.feeForId, id))
            );
            if (duplicate) {
                let editedFee = false;
                for (const fee of fees) {
                    // A fee without a period was added by hand or released its slot when edited, so it is the user's.
                    const edited =
                        fee.deletedAt === null &&
                        (fee.restoredAt !== null ||
                            corrected.has(fee.id) ||
                            fee.occurrencePeriod === null ||
                            changedSinceGeneration(fee.occurrencePeriod, fee.updatedAt.getTime(), fee.date.getTime()));
                    const standing = fee.deletedAt === null || fee.occurrencePeriod === `duplicate/${fee.id}`;
                    if (edited || (standing && (yield* hasExtras(db, fee.id)))) {
                        editedFee = true;
                        break;
                    }
                }
                if (!editedFee && !(yield* hasExtras(db, id))) {
                    // Mark child fees as synthetic too, so a late offline edit can recover the pair.
                    yield* query("write", () =>
                        db
                            .update(transactions)
                            .set({ occurrencePeriod: sql`'duplicate/' || ${transactions.id}` })
                            .where(and(eq(transactions.feeForId, id), isNull(transactions.deletedAt)))
                    );
                    yield* tombstone(db, "row", id, deletedAt).pipe(Effect.mapError(failedAt("write")));
                    for (const name of ENTRY_CASCADE) {
                        touched.add(name);
                    }
                    continue;
                }
            }
            for (const taken of [parent, ...fees]) {
                if (taken.deletedAt !== null && taken.occurrencePeriod === `duplicate/${taken.id}`) {
                    const stamp = restoreStamp(taken, now);
                    if (taken === parent) {
                        // The synthetic delete cascaded like a user delete, so its loans and plans come back with it.
                        yield* restoreEntry(db, taken.id, { deletedAt: taken.deletedAt, now, restoredAt: stamp }).pipe(
                            Effect.mapError(failedAt("write"))
                        );
                        for (const name of ENTRY_CASCADE) {
                            touched.add(name);
                        }
                    }
                    yield* query("write", () =>
                        db
                            .update(transactions)
                            .set({
                                ...oneOff,
                                occurrencePeriod: null,
                                deletedAt: null,
                                restoredAt: stamp,
                                updatedAt: stamp,
                            })
                            .where(eq(transactions.id, taken.id))
                    );
                    touched.add("transactions");
                }
            }
        }
    }
});

const isDatelessGoal = (row: PulledRow) =>
    row.table === "savingsGoals" && row.deletedAt === null && row.fields.targetDate == null;

// `targetDate` is NOT NULL here, so a goal with no deadline is left out. A tombstone would delete it everywhere.
const leaveOutGoal = Effect.fn("SyncCore.leaveOutGoal")(function* leaveOutGoal(
    db: Database,
    row: PulledRow,
    local: Row | undefined
) {
    if (local === undefined) {
        return "unchanged" as const;
    }
    yield* query("write", () => db.delete(savingsGoals).where(eq(savingsGoals.id, row.localId)));
    return "verbatim" as const;
});

function detachesFile(row: PulledRow, local: Row | undefined, { imageKey }: Row) {
    const { photos } = SYNCED_SPECS[row.table];
    if (photos === null || !isWireString(local?.imageUri)) {
        return false;
    }
    // Not even one still waiting to upload is anybody's replacement.
    if (row.deviceId === ERASED_BY) {
        return true;
    }
    if (!isWireString(local.imageKey)) {
        return false;
    }
    if (photos.dormant) {
        // A plain delete keeps the key, so only a peer's erase sends a deleted legacy photo without one.
        return row.deletedAt !== null && imageKey === null;
    }
    // Only detach the old key's file. A different file is a local replacement still waiting to upload.
    return local.imageKey !== imageKey && !needsUpload(local.imageUri, local.imageKey);
}

const writeRow = Effect.fn("SyncCore.writeRow")(function* writeRow(
    db: Database,
    row: PulledRow,
    local: Row | undefined,
    now: Date,
    calendar: LedgerCalendar | null | undefined,
    carriedLead?: number
) {
    const spec = SYNCED_SPECS[row.table];

    const lostCategory = row.table === "budgets" && (yield* resolveBudgetCategory(db, row, now));
    const lostTagPair = row.table === "transactionTags" && (yield* resolveTagLink(db, row, now));
    const rewritten = lostCategory || lostTagPair;

    const values = {
        ...toLocalFields(spec, row.fields),
        [spec.id.name]: row.localId,
    } satisfies Row;
    if (
        row.table === "transactions" &&
        row.fields.occurrencePeriod === undefined &&
        isWireString(local?.occurrencePeriod)
    ) {
        values.occurrencePeriod = local.occurrencePeriod;
    }
    if (calendar && values.date instanceof Date && Number.isFinite(values.date.getTime())) {
        const { day, month } = calendar(values.date);
        values.day = day;
        values.month = month;
    }
    values.updatedAt = rewritten ? now : DateTime.toDate(DateTime.makeUnsafe(row.updatedAt));
    if ("deletedAt" in spec.table) {
        values.deletedAt = rewritten ? now : toLocalDate(row.deletedAt);
    }
    if ("restoredAt" in spec.table) {
        values.restoredAt = toLocalDate(row.restoredAt);
    }
    if (lostCategory) {
        values.categoryId = null;
    }
    if (detachesFile(row, local, values)) {
        values.imageUri = null;
    }
    if (row.table === "transactions" && retiresSchedule(values)) {
        // Device-local and absent from the wire, so the upsert would keep a reminder on a charge a peer settled.
        values.reminderLeadDays = null;
    }
    // The successor inherits the lead the retiring carrier held here, unless it already chose one.
    if (
        carriedLead !== undefined &&
        !retiresSchedule(values) &&
        (local === undefined || local.reminderLeadDays == null)
    ) {
        values.reminderLeadDays = carriedLead;
    }
    if (!rewritten && changesNothing(local, values)) {
        return "unchanged" as const;
    }

    yield* Schema.decodeUnknownEffect(rowSchemaFor(row.table))(values).pipe(Effect.mapError(failedAt("write")));
    yield* query("write", () =>
        anyWriter(db).insert(spec.table).values(values).onConflictDoUpdate({ set: values, target: spec.id })
    );
    return rewritten ? ("rewritten" as const) : ("verbatim" as const);
});

/** A singleton by convention, not constraint, so unlike `budgets` it can hold two live rows. */
const reconcileMainBudget = Effect.fn("SyncCore.reconcileMainBudget")(function* reconcileMainBudget(
    db: Database,
    now: Date
) {
    const live = yield* query("read", () =>
        db
            .select({ id: mainBudget.id, updatedAt: mainBudget.updatedAt })
            .from(mainBudget)
            .where(isNull(mainBudget.deletedAt))
    );
    if (live.length < 2) {
        return false;
    }

    const survivor = live.reduce((best, row) =>
        keepsTheSlot(
            { localId: row.id, updatedAt: row.updatedAt.getTime() },
            { id: best.id, updatedAt: best.updatedAt.getTime() }
        )
            ? row
            : best
    );

    for (const row of live) {
        if (row.id === survivor.id) {
            continue;
        }
        yield* query("write", () =>
            db.update(mainBudget).set({ deletedAt: now, updatedAt: now }).where(eq(mainBudget.id, row.id))
        );
    }
    return true;
});

/**
 * A loan stays live when the writer that tombstoned its entry never knew about loans (bank void, web, MCP, an older
 * build). The entry's own stamp lets its undo lift both together. Only after the whole pull: a restored loan can
 * arrive a page before its restored entry.
 */
const sweepOrphanedLoans = Effect.fn("SyncCore.sweepOrphanedLoans")(function* sweepOrphanedLoans(
    db: Database,
    pulled: ApplyResult,
    now: Date
) {
    const dead = db
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.id, transfers.splitForId), isNotNull(transactions.deletedAt)));
    const swept = yield* query("write", () =>
        db
            .update(transfers)
            .set({
                deletedAt: sql`(SELECT ${transactions.deletedAt} FROM ${transactions} WHERE ${transactions.id} = ${transfers.splitForId})`,
                updatedAt: now,
            })
            .where(and(isNull(transfers.deletedAt), exists(dead)))
            .returning({ id: transfers.id })
    );
    return swept.length === 0 ? pulled : { ...pulled, tables: [...new Set([...pulled.tables, "transfers" as const])] };
});

/**
 * The entry is the authority on its date: a bank or web correction moves its live loans beside it. Each loan is
 * stamped one tick past its own `updatedAt`, so the automatic move loses to a later edit another device made.
 */
const alignLoans = Effect.fn("SyncCore.alignLoans")(function* alignLoans(db: Database, pulled: ApplyResult) {
    // A pull of loans alone realigns nothing, or two phones holding different dates would undo each other forever.
    if (!pulled.tables.includes("transactions")) {
        return pulled;
    }

    const moved = yield* transaction(
        db,
        // The read queues too: on the shared connection it would otherwise see a date from a save that rolls back.
        Effect.gen(function* write() {
            const zone = yield* ledgerZoneOf(db).pipe(Effect.mapError(failedAt("read")));
            const calendar = zone.timeZone === null ? null : zonedCalendar(zone).calendar;
            const misaligned = yield* query("read", () =>
                db
                    .select({
                        entryAmount: transactions.amount,
                        entryAmountUsd: transactions.amountUsd,
                        entryDate: transactions.date,
                        entryDay: transactions.day,
                        entryExchangeRate: transactions.exchangeRate,
                        entryMonth: transactions.month,
                        fromAmount: transfers.fromAmount,
                        fromCurrency: transfers.fromCurrency,
                        id: transfers.id,
                        toCurrency: transfers.toCurrency,
                        updatedAt: transfers.updatedAt,
                    })
                    .from(transfers)
                    .innerJoin(transactions, eq(transactions.id, transfers.splitForId))
                    .where(
                        and(
                            isNull(transfers.deletedAt),
                            isNull(transactions.deletedAt),
                            ne(transfers.date, transactions.date)
                        )
                    )
            );
            const ids: string[] = [];
            for (const loan of misaligned) {
                // Null included: any value `writeShares` would not write itself makes the next save reprice the loan.
                const fromAmountUsd = usdAtEntryRate(
                    {
                        amount: loan.entryAmount,
                        amountUsd: loan.entryAmountUsd,
                        exchangeRate: loan.entryExchangeRate,
                    },
                    loan.fromAmount
                );
                const { day, month } = calendar
                    ? calendar(loan.entryDate)
                    : { day: loan.entryDay, month: loan.entryMonth };
                const [updated] = yield* query("write", () =>
                    db
                        .update(transfers)
                        .set({
                            date: loan.entryDate,
                            day,
                            fromAmountUsd,
                            month,
                            updatedAt: new Date(loan.updatedAt.getTime() + 1),
                            ...(loan.toCurrency === loan.fromCurrency && { toAmountUsd: fromAmountUsd }),
                        })
                        // A save outside the transaction queue can land after the read, and keeps its whole row.
                        .where(
                            and(
                                eq(transfers.id, loan.id),
                                eq(transfers.updatedAt, loan.updatedAt),
                                isNull(transfers.deletedAt)
                            )
                        )
                        .returning({ id: transfers.id })
                );
                if (updated !== undefined) {
                    ids.push(updated.id);
                }
            }
            return ids;
        }),
        failedAt("transaction")
    );

    return moved.length === 0 ? pulled : { ...pulled, tables: [...new Set([...pulled.tables, "transfers" as const])] };
});

const settleLoans = Effect.fn("SyncCore.settleLoans")(function* settleLoans(
    db: Database,
    pulled: ApplyResult,
    now: Date
) {
    return yield* alignLoans(db, yield* sweepOrphanedLoans(db, pulled, now));
});

/**
 * Foreign keys go off for the batch: `seq` is last-modified order, so no page ordering resolves every reference.
 * Enforcement returns only if it was on, since `db/client.ts` leaves it off for a store holding orphans.
 */
export const applyPulledRows = Effect.fn("SyncCore.applyPulledRows")(function* applyPulledRows(
    db: Database,
    page: { rows: readonly PulledRow[]; cursor: number },
    now: Date = new Date(),
    { check = Effect.void, keepCursor = false }: { check?: WipeCheck; keepCursor?: boolean } = {}
) {
    if (page.rows.length === 0) {
        return nothingApplied();
    }

    return yield* withForeignKeysOff(
        db,
        transaction(
            db,
            check.pipe(
                Effect.mapError(failedAt("transaction")),
                Effect.andThen(writePulledRows(db, page, now, keepCursor))
            ),
            failedAt("transaction")
        )
    );
});

export const withForeignKeysOff = <A, E, R>(db: Database, body: Effect.Effect<A, E, R>) =>
    Effect.uninterruptible(
        Effect.gen(function* guarded() {
            const before = yield* Effect.try({
                catch: failedAt("foreignKeys"),
                try: () => db.all<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`),
            });
            const wasOn = before[0]?.foreign_keys === 1;

            // A no-op inside a transaction, which is why it is issued out here.
            if (wasOn) {
                yield* Effect.try({
                    catch: failedAt("foreignKeys"),
                    try: () => db.run(sql`PRAGMA foreign_keys = OFF`),
                });
            }
            const running = yield* Effect.exit(body);
            if (wasOn) {
                yield* Effect.try({ catch: failedAt("foreignKeys"), try: () => db.run(sql`PRAGMA foreign_keys = ON`) });
            }
            return yield* running;
        })
    );

/** The cursor check stops a page that returns rows without advancing the watermark from replaying forever. */
const walkLog = Effect.fn("SyncCore.walkLog")(function* walkLog(
    db: Database,
    pull: PullFn,
    from: number,
    now: Date,
    scope?: RereadScope
) {
    const tables = scope?.tables;
    let cursor = from;
    let caughtUp = false;
    let heldAt: number | undefined;
    let applied = 0;
    const touched = new Set<SyncedTable>();
    const check = yield* unlessWiped(db).pipe(Effect.mapError(failedAt("read")));
    const fetchPage = (after: number) =>
        pull({ cursor: after, limit: PULL_PAGE_LIMIT, ...(tables && { tables }) }).pipe(
            Effect.mapError(failedAt("pull"))
        );

    for (;;) {
        const page = yield* fetchPage(cursor);
        // Not a caught-up page: returning here would let `pullAndApply` retire the re-read markers.
        if (page === null) {
            return yield* new SyncSignedOut();
        }
        caughtUp = !page.hasMore;
        if (page.erased !== undefined) {
            yield* heardOfErase(db, page.erased, from > 0);
        }
        if (page.rows.length === 0) {
            break;
        }
        if (scope?.repair) {
            for (const table of yield* repairUnsyncedRestores(db, page.rows)) {
                touched.add(table);
            }
        }
        const rows = page.rows.filter((row) => !scope?.markersOnly.has(row.table) || row.restoredAt != null);
        const stored = Math.min(page.cursor, heldAt ?? page.cursor);
        const result = yield* applyPulledRows(db, { ...page, cursor: stored, rows }, now, {
            check,
            keepCursor: tables !== undefined,
        });
        heldAt = result.heldAt ?? heldAt;
        applied += result.applied;
        for (const table of result.tables) {
            touched.add(table);
        }
        if (page.cursor <= cursor) {
            break;
        }
        ({ cursor } = page);
        if (!page.hasMore) {
            break;
        }
    }
    return { applied, caughtUp, tables: [...touched] };
});

interface RereadScope {
    markersOnly: ReadonlySet<SyncedTable>;
    repair: boolean;
    tables: readonly SyncedTable[];
}

/** Where a build before `restoredAt` could restore, and so reject a peer's restore. */
const LEGACY_RESTORABLE = ["transactions", "transactionTags"] as const satisfies readonly SyncedTable[];

/**
 * Walks the log from this device's cursor, then any one-time re-read the migrations asked for. Never a cursor
 * reset: a full re-read would serve the server's tombstone for every row restored here before restores synced.
 */
export const pullAndApply = Effect.fn("SyncCore.pullAndApply")(function* pullAndApply(
    db: Database,
    pull: PullFn,
    now: Date = new Date()
) {
    if (!(yield* isSyncEnabled(db))) {
        return { ...nothingApplied(), caughtUp: false };
    }
    const main = yield* walkLog(db, pull, yield* getSyncCursor(db), now);
    const reread = yield* Meta.get(db, "syncReread").pipe(Effect.mapError(failedAt("read")));
    const restores = yield* Meta.get(db, "syncRestoresReread").pipe(Effect.mapError(failedAt("read")));
    if (reread === null && !restores) {
        return { ...(yield* settleLoans(db, main, now)), caughtUp: main.caughtUp };
    }
    const named = reread?.split(",") ?? [];
    const whole = SYNCED_TABLES.filter((table) => named.includes(table));
    const markersOnly = restores ? LEGACY_RESTORABLE.filter((table) => !whole.includes(table)) : [];
    const tables = [...whole, ...markersOnly];
    const extra =
        tables.length === 0
            ? { ...nothingApplied(), caughtUp: true }
            : yield* walkLog(db, pull, 0, now, { markersOnly: new Set(markersOnly), repair: restores, tables });
    const unsent = yield* query("read", () =>
        db.selectDistinct({ table: outbox.tableName }).from(outbox).where(inArray(outbox.tableName, whole))
    );
    // A row edited during the walk kept its own version, so what the server holds in a later column is still unread.
    const unread = whole.filter(
        (table) => SYNCED_SPECS[table].addedLater.length > 0 && unsent.some((entry) => entry.table === table)
    );
    yield* Meta.remove(db, ["syncReread", "syncRestoresReread"]).pipe(Effect.mapError(failedAt("write")));
    if (unread.length > 0) {
        yield* Meta.set(db, "syncReread", unread.join(",")).pipe(Effect.mapError(failedAt("write")));
    }
    const pulled = { applied: main.applied + extra.applied, tables: [...new Set([...main.tables, ...extra.tables])] };
    return { ...(yield* settleLoans(db, pulled, now)), caughtUp: main.caughtUp && extra.caughtUp };
});

const RESTORABLE = {
    installmentAllocations,
    installmentPlans,
    installments,
    outsidePayments,
    transactionTags,
    transactions,
    transfers,
} as const;

/**
 * Stamps restores made here before restores synced (live here, tombstoned on the server) so the next push carries
 * them. A row whose `updatedAt` never passed the delete came back via archive restore and is left alone.
 */
const repairUnsyncedRestores = Effect.fn("SyncCore.repairUnsyncedRestores")(function* repairUnsyncedRestores(
    db: Database,
    read: readonly PulledRow[]
) {
    const repaired: SyncedTable[] = [];
    yield* transaction(
        db,
        Effect.gen(function* write() {
            for (const [name, table] of Object.entries(RESTORABLE)) {
                // SAFETY: `RESTORABLE` is keyed by the synced table names it holds.
                const tableName = name as keyof typeof RESTORABLE;
                const tombstones = new Map(
                    read
                        .filter((row) => row.table === tableName && row.deletedAt !== null)
                        .map((row) => [row.localId, row])
                );
                if (tombstones.size === 0) {
                    continue;
                }
                const locals = yield* rowsById(db, tableName, [...tombstones.keys()]);
                for (const [id, served] of tombstones) {
                    const local = locals.get(id);
                    const updatedAt = toEpoch(local?.updatedAt);
                    if (
                        local === undefined ||
                        local.deletedAt != null ||
                        updatedAt === null ||
                        served.deletedAt === null ||
                        updatedAt <= served.deletedAt ||
                        era({ deletedAt: null, restoredAt: toEpoch(local.restoredAt) }) > era(served)
                    ) {
                        continue;
                    }
                    const stamp = restoreStamp(
                        {
                            deletedAt: toLocalDate(served.deletedAt),
                            restoredAt: toLocalDate(served.restoredAt ?? null),
                        },
                        DateTime.toDate(DateTime.makeUnsafe(updatedAt))
                    );
                    yield* query("write", () => db.update(table).set({ restoredAt: stamp }).where(eq(table.id, id)));
                    repaired.push(tableName);
                }
            }
        }),
        failedAt("transaction")
    );
    return repaired;
});

/** Push first, so a local edit reaches the server before the pull can hand back a peer's version of the row. */
export const runSync = Effect.fn("SyncCore.runSync")(function* runSync(
    db: Database,
    transport: { push: PushFn; pull: PullFn },
    now: Date = new Date()
) {
    const pushed = yield* drainOutbox(db, transport.push);
    // Read after the drain: a refused batch records the cap here, and a landed push clears it.
    const heldByLimit = yield* Meta.get(db, "syncHeldByLimit").pipe(Effect.mapError(failedAt("read")));
    const { applied, caughtUp, tables } = yield* pullAndApply(db, transport.pull, now);
    return { applied, caughtUp, heldByLimit, pushed, tables };
});
