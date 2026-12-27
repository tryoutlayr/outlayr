import { api } from "@outlayr/backend/convex/_generated/api";
import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { settingsOf } from "@outlayr/money/ledger-view";
import { useMirror, useTimers } from "@outlayr/shared/lifecycle";
import { convexCollectionOptions } from "@tanstack/convex-db-collection";
import { collectionOptions, useDbClient } from "@tanstack/react-db";
import type {
    Collection,
    CollectionConfig,
    CollectionOptions,
    DbClient,
    DehydratedDbState,
    NonSingleResult,
    SyncConfig,
    UtilsRecord,
} from "@tanstack/react-db";
import { ConvexError } from "convex/values";
import { useState, useSyncExternalStore } from "react";

import { convexClient } from "./convex";
import { CONVEX, SERVER, serverSeeds } from "./db";
import type { LedgerConvex } from "./db";
import type { LedgerBooks, RateRow } from "./ledger-books";
import { keepHistory, readHistory } from "./ledger-history";
import { createLedgerSync, isSavedCursor } from "./ledger-sync";
import type { LedgerSync, PulledRow, Seeded as SeedMeta } from "./ledger-sync";
import { profileOf, pushRows } from "./ledger-write";
import { browserRatesPublic } from "./profile";
import { noteProfileLost, profileLossCode } from "./profile-loss";
import { removeProfileAndSwitch } from "./profile-switch";
import { keepRateRow, publicRateRow, quotedCurrencies, rateCursors, rateWindowAt } from "./public-rates";

const convexOf = (db: DbClient) => db.requireDependency<LedgerConvex>(CONVEX);
const onServer = (db: DbClient) => db.getDependency<boolean>(SERVER) === true;

type TagTable = "tags" | "transactionTags";

type RecordTable = "transactionAttachments" | "transactionSplits";

type Stored = { [Table in Exclude<keyof LedgerBooks, "appMeta" | "exchangeRates">]: LedgerBooks[Table][number] } & {
    [Table in RecordTable | TagTable]: Doc<Table>;
};

type DocTable = keyof Stored;
type SyncedTable = DocTable | "appMeta";

// oxlint-disable-next-line typescript/consistent-type-definitions -- hydration chunks take string-keyed records, which an interface is not.
export type MetaRow = {
    key: string;
    updatedAt: number;
    value: string | null;
};

const metaOf = (row: PulledRow): MetaRow => ({
    key: row.localId,
    updatedAt: row.updatedAt,
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- pullSince types every table's fields loosely; this is the boundary.
    value: typeof row.fields.value === "string" ? row.fields.value : null,
});

const docOf = <Table extends DocTable>(row: PulledRow) =>
    // SAFETY: push checks a row's fields against the schema of the table it names,
    // so a pulled row is that table's document.
    ({
        ...row.fields,
        _creationTime: row.updatedAt,
        _id: row.localId,
        deletedAt: row.deletedAt,
        deviceId: row.deviceId,
        localId: row.localId,
        restoredAt: row.restoredAt,
        seq: row.seq,
        updatedAt: row.updatedAt,
        userId: "",
    }) as Stored[Table];

type Loadable = Pick<Collection, "preload" | "reload" | "status">;

const start = (collection: Loadable) => (collection.status === "error" ? collection.reload() : collection.preload());

const RETRY_WAITS_MS = [500, 1500, 4000, 8000];

// A busy server can time this query out at Convex's 1 s limit, and one failure must not sink the page.
// A ConvexError is a refusal (no Pro, signed out), which would only say the same thing again.
const load = async (collection: Loadable) => {
    for (const wait of RETRY_WAITS_MS) {
        try {
            // oxlint-disable-next-line no-await-in-loop -- each try waits on the one before it.
            return await start(collection);
        } catch (error) {
            if (error instanceof ConvexError) {
                throw error;
            }
            // oxlint-disable-next-line no-await-in-loop -- the wait is the point.
            await new Promise((resolve) => {
                setTimeout(resolve, wait);
            });
        }
    }
    return start(collection);
};

const syncedTables: SyncedTable[] = [];
const openers: ((db: DbClient) => Loadable)[] = [];

// A restored seed carries plain strings; only a table this client syncs has a name the pull knows.
const syncedSeededTables = (tables: readonly string[]) =>
    tables.filter((table): table is SyncedTable => syncedTables.some((known) => known === table));

// Without explicit types, TypeScript 7 matches `collection()` to its schema overload and every row is `never`.
export const openTable = <Row extends object, Key extends string | number, Utils extends UtilsRecord>(
    db: DbClient,
    options: CollectionOptions<Row, Key, never, Utils> & NonSingleResult
) =>
    // oxlint-disable-next-line no-restricted-properties -- the one call that spells out the types
    db.collection<Row, Key, Utils>(options);

const ledgerTable = <Row extends object, Key extends string | number, Utils extends UtilsRecord>(
    options: CollectionOptions<Row, Key, never, Utils> & NonSingleResult
) => {
    openers.push((db) => openTable(db, options));
    return options;
};

const copyKeys = new WeakMap<DbClient, string>();

const engines = new WeakMap<DbClient, LedgerSync<SyncedTable>>();

export function ledgerSync(db: DbClient) {
    const running = engines.get(db);
    if (running) {
        return running;
    }
    const convex = convexOf(db);
    const profileId = profileOf(db);
    const scope = profileId === null ? {} : { profileId };
    const engine = createLedgerSync({
        history: async (seed) => {
            const key = copyKeys.get(db);
            return key &&
                profileId === null &&
                syncedTables.every((table) => table === "transactionTags" || seed.tables.includes(table))
                ? readHistory(db, key, seed)
                : null;
        },
        onStale: () => window.location.reload(),
        onStopped: (error) => {
            if (profileId !== null && profileLossCode(error) !== null) {
                noteProfileLost();
                void removeProfileAndSwitch(profileId);
            }
        },
        source: {
            head: () => convex.watchQuery(api.sync.currentSeq, scope),
            pull: (cursor, seeded, limit) =>
                convex.watchQuery(api.sync.pullSinceV2, {
                    compact: 2,
                    cursor,
                    ...(limit !== undefined && { limit }),
                    ...(seeded && { seeded: { ...seeded, tables: syncedSeededTables(seeded.tables) } }),
                    tables: syncedTables,
                    ...scope,
                }),
        },
        tables: syncedTables,
    });
    engines.set(db, engine);
    return engine;
}

const nothingSynced = () => 0;
const noChanges = () => () => undefined;

/** The seq the ledger tables show, so a bank comparison waits for the rows a pull filed. */
export function useSyncedThrough(): number {
    const db = useDbClient();
    // The server's DbClient has no Convex client to sync with, so it renders as nothing synced yet.
    const sync = onServer(db) ? null : ledgerSync(db);
    return useSyncExternalStore(sync?.subscribe ?? noChanges, sync?.syncedThrough ?? nothingSynced, nothingSynced);
}

interface Storing<Row> {
    getKey: (row: Row) => string;
    keepsDeleted: boolean;
    rowOf: (pulled: PulledRow) => Row;
}

type Seeded = DehydratedDbState["collections"][number]["rows"][number];

const seeders = new Map<SyncedTable, (rows: readonly PulledRow[]) => Seeded[]>();

// A row changed while the server paged through the pull comes back again on a later page, so the last copy wins.
const seederOf =
    <Row extends object>(storing: Storing<Row>) =>
    (rows: readonly PulledRow[]) => {
        const latest = new Map(
            rows.map((row) => {
                const value = storing.rowOf(row);
                return [storing.getKey(value), { deleted: row.deletedAt !== null, value }] as const;
            })
        );
        return [...latest].flatMap(([key, { deleted, value }]) =>
            deleted && !storing.keepsDeleted ? [] : [{ key, value }]
        );
    };

// The server pulls the whole ledger before it renders, so its tables are seeded through hydration and never subscribe.
// The cursor is held only to hand it on to the browser's tables.
const serverSync = <Row extends object>(): SyncConfig<Row, string> => {
    let meta: unknown;
    return {
        exportSyncMeta: () => meta,
        importSyncMeta: (seeded) => {
            meta = seeded;
        },
        sync: ({ markReady }) => {
            markReady();
        },
    };
};

const syncedConfig = <Row extends object>(db: DbClient, table: SyncedTable, storing: Storing<Row>) => {
    if (onServer(db)) {
        return { gcTime: 0, getKey: storing.getKey, id: `ledger.${table}`, sync: serverSync<Row>() };
    }
    const sync: SyncConfig<Row, string> = {
        exportSyncMeta: () => ledgerSync(db).saved(),
        importSyncMeta: (meta) => {
            if (isSavedCursor(meta)) {
                if (table === "accounts" && meta.copyKey && profileOf(db) === null) {
                    copyKeys.set(db, meta.copyKey);
                }
                ledgerSync(db).restore(table, meta);
            }
        },
        rowUpdateMode: "full",
        sync: ({ begin, commit, fail, markReady, write }) =>
            ledgerSync(db).attach(table, {
                apply: (rows) => {
                    begin();
                    for (const row of rows) {
                        if (row.deletedAt === null || storing.keepsDeleted) {
                            write({ type: "update", value: storing.rowOf(row) });
                        } else {
                            write({ key: row.localId, type: "delete" });
                        }
                    }
                    return commit();
                },
                fail,
                ready: markReady,
            }),
    };
    return { gcTime: 0, getKey: storing.getKey, id: `ledger.${table}`, sync };
};

const docs = <Table extends DocTable>(table: Table, keepsDeleted = true) => {
    syncedTables.push(table);
    const storing: Storing<Stored[Table]> = { getKey: (row) => row.localId, keepsDeleted, rowOf: docOf<Table> };
    seeders.set(table, seederOf(storing));
    return collectionOptions(`ledger.${table}`, (db) => syncedConfig(db, table, storing));
};

export const saveMeta = async (db: DbClient, mutations: readonly { modified: MetaRow }[]) => {
    const seq = await pushRows(
        db,
        mutations.map(({ modified }) => ({
            deletedAt: null,
            fields: { value: modified.value },
            localId: modified.key,
            table: "appMeta",
            updatedAt: modified.updatedAt,
        }))
    );
    await ledgerSync(db).reached(seq);
};

const settings = () => {
    syncedTables.push("appMeta");
    const storing: Storing<MetaRow> = { getKey: (row) => row.key, keepsDeleted: true, rowOf: metaOf };
    seeders.set("appMeta", seederOf(storing));
    return collectionOptions("ledger.appMeta", (db): CollectionConfig<MetaRow, string> => ({
        ...syncedConfig(db, "appMeta", storing),
        onInsert: ({ transaction }) => saveMeta(db, transaction.mutations),
        onUpdate: ({ transaction }) => saveMeta(db, transaction.mutations),
    }));
};

export const ledgerCollections = {
    accounts: ledgerTable(docs("accounts")),
    appMeta: ledgerTable(settings()),
    budgetPlans: ledgerTable(docs("budgetPlans")),
    budgets: ledgerTable(docs("budgets")),
    categories: ledgerTable(docs("categories")),
    exchangeRates: collectionOptions("ledger.exchangeRates", (db) =>
        onServer(db) || browserRatesPublic()
            ? {
                  getKey: (row: ExchangeRate) => row._id,
                  id: "ledger.exchangeRates",
                  sync: serverSync<ExchangeRate>(),
              }
            : convexCollectionOptions<typeof api.ledger.exchangeRates, RateRow>({
                  client: convexOf(db),
                  getKey: (row) => row._id,
                  queryArgs: {},
                  id: "ledger.exchangeRates",
                  query: api.ledger.exchangeRates,
              })
    ),
    installmentAllocations: ledgerTable(docs("installmentAllocations")),
    installmentPlans: ledgerTable(docs("installmentPlans")),
    installments: ledgerTable(docs("installments")),
    mainBudget: ledgerTable(docs("mainBudget")),
    outsideMoves: ledgerTable(docs("outsideMoves")),
    outsidePayments: ledgerTable(docs("outsidePayments")),
    savingsGoals: ledgerTable(docs("savingsGoals")),
    tags: ledgerTable(docs("tags")),
    transactionAttachments: ledgerTable(docs("transactionAttachments")),
    transactionSplits: ledgerTable(docs("transactionSplits")),
    transactionTags: ledgerTable(docs("transactionTags")),
    transactions: ledgerTable(docs("transactions", false)),
    transfers: ledgerTable(docs("transfers", false)),
} satisfies Record<keyof LedgerBooks | RecordTable | TagTable, { id: string }>;

export function showMeta(db: DbClient, { key, updatedAt, value }: MetaRow) {
    const meta = openTable(db, ledgerCollections.appMeta);
    if (meta.has(key)) {
        meta.update(key, (draft) => {
            draft.value = value;
            draft.updatedAt = updatedAt;
        });
    } else {
        meta.insert({ key, updatedAt, value });
    }
}

export type ExchangeRate = LedgerBooks["exchangeRates"][number];

const inCurrency = (books: LedgerBooks, currency: string): LedgerBooks => ({
    ...books,
    appMeta: [...books.appMeta.filter((row) => row.key !== "currency"), { key: "currency", value: currency }],
});

/** Past this the switch goes ahead: offline or without rates, the totals say what they leave out. */
const RATES_WAIT_MS = 5000;

/** Fetches the rates the books need. After a main currency change, the books keep the previous currency until the new
 * one's rates answer, or every total would leave its money out for a moment and then jump. */
export function useRatedBooks(books: LedgerBooks): LedgerBooks {
    const db = useDbClient();
    const [answered, setAnswered] = useState<string | null>(null);
    const quoteKey = quotedCurrencies(books).join("|");
    useMirror([db, quoteKey], () => {
        if (!browserRatesPublic()) {
            return;
        }
        const wanted = new Set(quoteKey === "" ? [] : quoteKey.split("|"));
        const at = rateWindowAt();
        const cursors = rateCursors(wanted);
        const unanswered = new Set(cursors);
        const answer = (cursor: number) => {
            unanswered.delete(cursor);
            if (unanswered.size === 0) {
                setAnswered(quoteKey);
            }
        };
        const stops = cursors.map((cursor) => {
            const watch = convexClient().watchQuery(api.exchangeRates.pullRates, { at, cursor });
            const apply = () => {
                let page: ReturnType<typeof watch.localQueryResult>;
                try {
                    page = watch.localQueryResult();
                } catch {
                    answer(cursor);
                    return;
                }
                if (page === undefined) {
                    return;
                }
                const rows = page.rows
                    .filter((row) => keepRateRow(row, wanted))
                    .map((row) => {
                        const rate = publicRateRow(row);
                        return { key: rate._id, value: rate };
                    });
                if (rows.length > 0) {
                    db.applyCollectionChunk({ collectionId: ledgerCollections.exchangeRates.id, rows });
                }
                answer(cursor);
            };
            const stop = watch.onUpdate(apply);
            apply();
            return stop;
        });
        return () => {
            for (const stop of stops) {
                stop();
            }
        };
    });
    const { currency } = settingsOf(books.appMeta);
    const [shown, setShown] = useState(currency);
    const timers = useTimers();
    useMirror([currency, shown], () => {
        if (shown === currency) {
            return;
        }
        return timers.after(RATES_WAIT_MS, () => setShown(currency));
    });
    if (shown === currency) {
        return books;
    }
    const ready =
        rateCursors([currency]).length === 0 ||
        (browserRatesPublic() ? answered === quoteKey : books.exchangeRates.some((row) => row.quote === currency));
    if (!ready) {
        return inCurrency(books, shown);
    }
    setShown(currency);
    return books;
}

export const syncedTableNames = (): readonly SyncedTable[] => syncedTables;

export function pulledBooks(rows: readonly PulledRow[], exchangeRates: readonly ExchangeRate[]): LedgerBooks {
    const byTable = seedTables(rows);
    type SeedRows = Stored & { appMeta: MetaRow };
    // SAFETY: docs() and settings() register each typed collection and its seeder together under the same table.
    const docsIn = <Table extends SyncedTable>(table: Table) =>
        (byTable.get(table) ?? []).map(({ value }) => value as SeedRows[Table]);
    return {
        accounts: docsIn("accounts"),
        appMeta: docsIn("appMeta"),
        budgetPlans: docsIn("budgetPlans"),
        budgets: docsIn("budgets"),
        categories: docsIn("categories"),
        exchangeRates,
        installmentAllocations: docsIn("installmentAllocations"),
        installmentPlans: docsIn("installmentPlans"),
        installments: docsIn("installments"),
        mainBudget: docsIn("mainBudget"),
        outsideMoves: docsIn("outsideMoves"),
        outsidePayments: docsIn("outsidePayments"),
        savingsGoals: docsIn("savingsGoals"),
        transactionSplits: docsIn("transactionSplits"),
        transactions: docsIn("transactions"),
        transfers: docsIn("transfers"),
    };
}

// The server holds immutable row arrays until the authenticated clock changes. Rates and sync metadata are per request.
const seededRows = new WeakMap<readonly PulledRow[], Map<SyncedTable, Seeded[]>>();

function seedTables(rows: readonly PulledRow[]) {
    const existing = seededRows.get(rows);
    if (existing) {
        return existing;
    }
    const byTable = Map.groupBy(rows, (row) => row.table);
    const result = new Map<SyncedTable, Seeded[]>();
    for (const table of syncedTables) {
        const group = byTable.get(table);
        const seed = seeders.get(table);
        if (group && seed) {
            result.set(table, seed(group));
        }
    }
    seededRows.set(rows, result);
    return result;
}

// The same chunks a client sync would have written, with the cursor their rows reach.
export function ledgerSeed(
    rows: readonly PulledRow[],
    cursor: number,
    rates: readonly ExchangeRate[],
    seeded?: SeedMeta,
    copyKey?: string
): DehydratedDbState["collections"] {
    // Every write consumes a unique sequence across all tables. Any gap might hide an older row or tombstone.
    const complete = seeded && rows.length === seeded.through && rows.every((row, index) => row.seq === index + 1);
    const byTable = seedTables(rows);
    const synced = syncedTables.map((table) => ({
        collectionId: `ledger.${table}`,
        rows: byTable.get(table) ?? [],
        syncMeta: {
            cursor: complete ? rows.length : cursor,
            ...(seeded && { seeded }),
            ...(table === "accounts" && copyKey && { copyKey }),
        },
    }));
    return [
        ...synced,
        {
            collectionId: ledgerCollections.exchangeRates.id,
            rows: rates.map((rate) => ({ key: rate._id, value: rate })),
        },
    ];
}

const landedClients = new WeakSet<DbClient>();
const landingListeners = new Set<() => void>();

export function keepLedgerHistory(db: DbClient) {
    const key = copyKeys.get(db);
    if (!key || profileOf(db) !== null) {
        return;
    }
    const engine = ledgerSync(db);
    let pending: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
        clearTimeout(pending);
        pending = setTimeout(() => {
            void keepHistory(db, key, engine.syncedThrough()).catch(() => undefined);
        }, 100);
    };
    let stopped = false;
    const unsubscribe = engine.subscribe(() => {
        if (landedClients.has(db)) {
            save();
        }
    });
    void engine
        .landed()
        .then(() => {
            if (!stopped) {
                save();
            }
        })
        .catch(() => undefined);
    return () => {
        stopped = true;
        clearTimeout(pending);
        unsubscribe();
    };
}

export function markLanded(db: DbClient) {
    landedClients.add(db);
    for (const listener of landingListeners) {
        listener();
    }
}

const watchLanding = (changed: () => void) => {
    landingListeners.add(changed);
    return () => {
        landingListeners.delete(changed);
    };
};

const notLanded = () => false;

export function useLanded() {
    const db = useDbClient();
    return useSyncExternalStore(watchLanding, () => landedClients.has(db), notLanded);
}

export const preloadLedger = (db: DbClient) =>
    Promise.all([load(openTable(db, ledgerCollections.exchangeRates)), ...openers.map((open) => start(open(db)))]);

const seedValues = new WeakMap<Seeded[], object[]>();

function serverRows<Row extends object>(db: DbClient, id: string) {
    const chunk = serverSeeds.get(db)?.find((each) => each.collectionId === id);
    if (!chunk) {
        return undefined;
    }
    const rows = seedValues.get(chunk.rows) ?? chunk.rows.map(({ value }) => value);
    seedValues.set(chunk.rows, rows);
    // SAFETY: ledgerSeed and the typed collection use the same registered table and row decoder.
    return rows as Row[];
}

const rowsOf = <Row extends object, Key extends string | number, Utils extends UtilsRecord>(
    db: DbClient,
    options: CollectionOptions<Row, Key, never, Utils> & NonSingleResult
) => serverRows<Row>(db, options.id) ?? openTable(db, options).toArray;

interface Watched<Rows extends readonly unknown[]> {
    readonly toArray: Rows;
    subscribeChanges: (listener: () => void, options: { includeInitialState: false }) => { unsubscribe: () => void };
}

const sameRows = (left: readonly unknown[], right: readonly unknown[]) =>
    left.length === right.length && left.every((row, index) => row === right[index]);

// Not useLiveQuery: the router streams every live query's rows into the page beside the
// hydrated tables, so each row went twice.
export function rowStore<Rows extends readonly unknown[]>(collection: Watched<Rows>) {
    let rows = collection.toArray;
    return {
        read: () => rows,
        subscribe: (changed: () => void) => {
            // Without this, a subscription hides deletes of rows it never delivered, which is every row read at load.
            const subscription = collection.subscribeChanges(
                () => {
                    rows = collection.toArray;
                    changed();
                },
                { includeInitialState: false }
            );
            // A sync write can land between the render and this subscription.
            const now = collection.toArray;
            if (!sameRows(now, rows)) {
                rows = now;
                changed();
            }
            return () => subscription.unsubscribe();
        },
    };
}

export function useRows<Row extends object, Key extends string | number, Utils extends UtilsRecord>(
    options: CollectionOptions<Row, Key, never, Utils> & NonSingleResult
) {
    const db = useDbClient();
    const rows = serverRows<Row>(db, options.id);
    const store = rows ? { read: () => rows, subscribe: noChanges } : rowStore(openTable(db, options));
    return useSyncExternalStore(store.subscribe, store.read, store.read);
}

export const ledgerBooks = (db: DbClient): LedgerBooks => ({
    accounts: rowsOf(db, ledgerCollections.accounts),
    appMeta: rowsOf(db, ledgerCollections.appMeta),
    budgetPlans: rowsOf(db, ledgerCollections.budgetPlans),
    budgets: rowsOf(db, ledgerCollections.budgets),
    categories: rowsOf(db, ledgerCollections.categories),
    exchangeRates: rowsOf(db, ledgerCollections.exchangeRates),
    installmentAllocations: rowsOf(db, ledgerCollections.installmentAllocations),
    installmentPlans: rowsOf(db, ledgerCollections.installmentPlans),
    installments: rowsOf(db, ledgerCollections.installments),
    mainBudget: rowsOf(db, ledgerCollections.mainBudget),
    outsideMoves: rowsOf(db, ledgerCollections.outsideMoves),
    outsidePayments: rowsOf(db, ledgerCollections.outsidePayments),
    savingsGoals: rowsOf(db, ledgerCollections.savingsGoals),
    transactionSplits: rowsOf(db, ledgerCollections.transactionSplits),
    transactions: rowsOf(db, ledgerCollections.transactions),
    transfers: rowsOf(db, ledgerCollections.transfers),
});

export function useLedgerBooks(): LedgerBooks {
    const accounts = useRows(ledgerCollections.accounts);
    const appMeta = useRows(ledgerCollections.appMeta);
    const budgetPlans = useRows(ledgerCollections.budgetPlans);
    const budgets = useRows(ledgerCollections.budgets);
    const categories = useRows(ledgerCollections.categories);
    const exchangeRates = useRows(ledgerCollections.exchangeRates);
    const installmentAllocations = useRows(ledgerCollections.installmentAllocations);
    const installmentPlans = useRows(ledgerCollections.installmentPlans);
    const installments = useRows(ledgerCollections.installments);
    const mainBudget = useRows(ledgerCollections.mainBudget);
    const outsideMoves = useRows(ledgerCollections.outsideMoves);
    const outsidePayments = useRows(ledgerCollections.outsidePayments);
    const savingsGoals = useRows(ledgerCollections.savingsGoals);
    const transactionSplits = useRows(ledgerCollections.transactionSplits);
    const transactions = useRows(ledgerCollections.transactions);
    const transfers = useRows(ledgerCollections.transfers);
    return {
        accounts,
        appMeta,
        budgetPlans,
        budgets,
        categories,
        exchangeRates,
        installmentAllocations,
        installmentPlans,
        installments,
        mainBudget,
        outsideMoves,
        outsidePayments,
        savingsGoals,
        transactionSplits,
        transactions,
        transfers,
    };
}

export type Tag = Stored["tags"];
export type TagLink = Stored["transactionTags"];

export interface TagBooks {
    links: readonly TagLink[];
    tags: readonly Tag[];
}

export const tagBooks = (db: DbClient): TagBooks => ({
    links: rowsOf(db, ledgerCollections.transactionTags),
    tags: rowsOf(db, ledgerCollections.tags),
});

export function useTagBooks(): TagBooks {
    const links = useRows(ledgerCollections.transactionTags);
    const tags = useRows(ledgerCollections.tags);
    return { links, tags };
}

export type Attachment = Stored["transactionAttachments"];
export type SplitPart = Stored["transactionSplits"];

export interface RecordBooks {
    attachments: readonly Attachment[];
    splits: readonly SplitPart[];
}

export const recordBooks = (db: DbClient): RecordBooks => ({
    attachments: rowsOf(db, ledgerCollections.transactionAttachments),
    splits: rowsOf(db, ledgerCollections.transactionSplits),
});

export function useRecordBooks(): RecordBooks {
    const attachments = useRows(ledgerCollections.transactionAttachments);
    const splits = useRows(ledgerCollections.transactionSplits);
    return { attachments, splits };
}
