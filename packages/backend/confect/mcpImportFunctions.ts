import { isPickableCurrency } from "@outlayr/money/currency";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { isoDay } from "@outlayr/money/ledger-zone";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { Doc } from "../convex/_generated/dataModel";
import type { DatabaseReader as RawReader } from "../convex/_generated/server";
import type { AccountsDoc, CategoriesDoc } from "./_generated/docs";
import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, MutationCtx, QueryCtx } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import categoriesTable from "./_generated/tables/categories";
import transactionsTable from "./_generated/tables/transactions";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { dieAsConvexError } from "./lib/convexError";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { entryAmount, insertEntryRow, loadMerchantMemory, newestMatchingCategory } from "./lib/mcpEntryWrite";
import { managementError, writeRates } from "./lib/mcpManagement";
import { isoTimestamp, resolveEntryInstant } from "./lib/mcpTimestamp";
import { findMerchantRule, ruleLook } from "./lib/merchantRules";
import { refuseWhileDeleting, seqCounter } from "./lib/syncGuards";
import { emitEntriesFiled } from "./lib/webhookEvents";
import type { FiledEntry } from "./lib/webhookEvents";
import { choicesOf, EntryNeedsPro, InvalidDate, keyedLocalId, named, UnknownCurrency, UnknownName } from "./mcpEntries";
import spec from "./mcpEntries.spec";
import type {
    CategorySourceValue,
    ImportBatchRowValue,
    ImportMatchValue,
    ImportRowInputValue,
    ImportRowValue,
    ImportedRowResultValue,
    PreviewImportResult,
} from "./mcpImport";
import {
    batchRowsProblem,
    duplicateRefusalMessage,
    importRowContent,
    ledgerCurrency,
    matchBatchRow,
    matchLedgerRow,
    MAX_IMPORT_KEY,
    MAX_IMPORT_MATCHES,
    mergeLedgerWindows,
    roundedAmount,
    validationProblemMessage,
} from "./mcpImport";
import { setting, zoneOffset } from "./mcpLedger.impl";
import { isPro } from "./revenuecat";

type AccountDirective =
    | { readonly kind: "none" }
    | { readonly kind: "name"; readonly name: string }
    | { readonly kind: "id"; readonly id: string };

type CategoryDirective =
    | { readonly kind: "blank" }
    | { readonly kind: "name"; readonly name: string }
    | { readonly kind: "id"; readonly id: string }
    | { readonly kind: "omitted" };

interface ResolveInput {
    readonly rowId: string;
    readonly kind: ImportRowValue["kind"];
    readonly amount: number;
    readonly date: string | undefined;
    readonly timestamp: string | undefined;
    readonly currency: string | undefined;
    readonly note: string | undefined;
    readonly account: AccountDirective;
    readonly category: CategoryDirective;
}

interface ResolveContext {
    readonly userId: string;
    readonly now: number;
    readonly offsetAt: OffsetAt;
    readonly fallbackCurrency: string;
    readonly accountRows: readonly AccountsDoc[];
    readonly categoryRows: readonly CategoriesDoc[];
    readonly recentRows: readonly Doc<"transactions">[];
}

interface ResolvedOk {
    readonly ok: true;
    readonly row: ImportRowValue;
    readonly dateInstant: number;
    readonly accountName: string | null;
    readonly categoryName: string | null;
    readonly categorySource: CategorySourceValue;
}

interface ResolvedFail {
    readonly ok: false;
    readonly rowId: string;
    readonly problems: string[];
}

const previewAccountDirective = (input: ImportRowInputValue): AccountDirective => {
    if (input.accountId !== undefined) {
        if (input.accountId === null) {
            return { kind: "none" };
        }
        return { kind: "id", id: input.accountId };
    }
    if (input.account !== undefined && input.account !== null) {
        return { kind: "name", name: input.account };
    }
    return { kind: "none" };
};

const previewCategoryDirective = (input: ImportRowInputValue): CategoryDirective => {
    if (input.categoryId !== undefined) {
        if (input.categoryId === null) {
            return { kind: "blank" };
        }
        return { kind: "id", id: input.categoryId };
    }
    if (input.category === undefined) {
        return { kind: "omitted" };
    }
    if (input.category === null) {
        return { kind: "blank" };
    }
    return { kind: "name", name: input.category };
};

const directivesFromPreview = (input: ImportRowInputValue): ResolveInput => ({
    account: previewAccountDirective(input),
    amount: input.amount,
    category: previewCategoryDirective(input),
    currency: input.currency,
    date: input.date,
    timestamp: input.timestamp,
    kind: input.kind,
    note: input.note,
    rowId: input.rowId,
});

const directivesFromImport = (row: ImportBatchRowValue): ResolveInput => ({
    account: row.accountId === null ? { kind: "none" } : { kind: "id", id: row.accountId },
    amount: row.amount,
    category: row.categoryId === null ? { kind: "blank" } : { kind: "id", id: row.categoryId },
    currency: row.currency,
    date: row.date,
    timestamp: row.timestamp,
    kind: row.kind,
    note: row.note,
    rowId: row.rowId,
});

interface Checked<T> {
    readonly value: T | null;
    readonly problem: string | null;
}

const checkedAmount = (raw: number, currency: string): Effect.Effect<Checked<number>, never> =>
    entryAmount(raw, currency).pipe(
        Effect.map((value) => ({ problem: null, value })),
        Effect.catchTags({
            InvalidAmount: (error) => Effect.succeed({ problem: error.message, value: null }),
        })
    );

const checkedInstant = (input: ResolveInput, now: number, offsetAt: OffsetAt): Effect.Effect<Checked<number>, never> =>
    resolveEntryInstant(input, now, offsetAt).pipe(
        Effect.map((value) => ({ problem: null, value })),
        Effect.catch((error) => Effect.succeed({ problem: error.message, value: null }))
    );

const checkedName = <T extends { readonly name: string | null }>(
    rows: readonly T[],
    wanted: string,
    label: string
): Effect.Effect<Checked<T>, never> =>
    named(rows, wanted, label).pipe(
        Effect.map((value) => ({ problem: null, value })),
        Effect.catchTags({
            AmbiguousName: (error) => Effect.succeed({ problem: error.message, value: null }),
            UnknownName: (error) => Effect.succeed({ problem: error.message, value: null }),
        })
    );

const archivedProblem = (account: AccountsDoc) => {
    if ((account.archivedAt ?? null) === null) {
        return null;
    }
    return `${account.name} is archived. Unarchive it before importing entries into it.`;
};

interface AccountResult {
    readonly account: AccountsDoc | null;
    readonly problem: string | null;
}

const resolveAccount = Effect.fn("McpImport.resolveAccount")(function* resolveAccount(
    directive: AccountDirective,
    accountRows: readonly AccountsDoc[]
) {
    if (directive.kind === "none") {
        return { account: null, problem: null } satisfies AccountResult;
    }
    if (directive.kind === "id") {
        const accountId = directive.id;
        const found = accountRows.find((row) => row.deletedAt === null && row.localId === accountId) ?? null;
        if (found === null) {
            return { account: null, problem: "Account not found." } satisfies AccountResult;
        }
        const problem = archivedProblem(found);
        if (problem === null) {
            return { account: found, problem: null } satisfies AccountResult;
        }
        return { account: null, problem } satisfies AccountResult;
    }
    const live = accountRows.filter((row) => row.deletedAt === null);
    const matched = yield* checkedName(live, directive.name, "account");
    if (matched.problem !== null) {
        return { account: null, problem: matched.problem } satisfies AccountResult;
    }
    if (matched.value === null) {
        return { account: null, problem: "Account not found." } satisfies AccountResult;
    }
    const problem = archivedProblem(matched.value);
    if (problem === null) {
        return { account: matched.value, problem: null } satisfies AccountResult;
    }
    return { account: null, problem } satisfies AccountResult;
});

interface CategoryResult {
    readonly category: CategoriesDoc | null;
    readonly categorySource: CategorySourceValue;
    readonly problem: string | null;
}

const inferCategory = Effect.fn("McpImport.inferCategory")(function* inferCategory(
    context: ResolveContext,
    liveCategories: readonly CategoriesDoc[],
    descriptor: string,
    currency: string,
    income: boolean
) {
    const rule = descriptor === "" ? null : yield* findMerchantRule(context.userId, descriptor, currency);
    if (rule !== null) {
        const fromRule = liveCategories.find((row) => row.localId === rule.categoryId) ?? null;
        if (fromRule !== null) {
            return {
                category: fromRule,
                categorySource: "rule" as const,
                problem: null,
            } satisfies CategoryResult;
        }
    }
    const liveIds = new Set(liveCategories.map((row) => row.localId));
    const remembered = newestMatchingCategory(context.recentRows, descriptor, income, liveIds);
    if (remembered !== null) {
        const fromHistory = liveCategories.find((row) => row.localId === remembered) ?? null;
        if (fromHistory !== null) {
            return {
                category: fromHistory,
                categorySource: "history" as const,
                problem: null,
            } satisfies CategoryResult;
        }
    }
    return {
        category: null,
        categorySource: "given" as const,
        problem: "No category matched this row. Pass a category or categoryId, or pass null to leave it blank.",
    } satisfies CategoryResult;
});

const resolveCategory = Effect.fn("McpImport.resolveCategory")(function* resolveCategory(
    input: ResolveInput,
    context: ResolveContext,
    liveCategories: readonly CategoriesDoc[],
    descriptor: string,
    currency: string
) {
    const directive = input.category;
    if (directive.kind === "blank") {
        return {
            category: null,
            categorySource: "blank" as const,
            problem: null,
        } satisfies CategoryResult;
    }
    if (directive.kind === "id") {
        const found = liveCategories.find((row) => row.localId === directive.id) ?? null;
        if (found === null) {
            return {
                category: null,
                categorySource: "given" as const,
                problem: new UnknownName({
                    choices: choicesOf(liveCategories),
                    label: `${input.kind} category`,
                    wanted: directive.id,
                }).message,
            } satisfies CategoryResult;
        }
        return {
            category: found,
            categorySource: "given" as const,
            problem: null,
        } satisfies CategoryResult;
    }
    if (directive.kind === "name") {
        const matched = yield* checkedName(liveCategories, directive.name, `${input.kind} category`);
        if (matched.problem !== null) {
            return {
                category: null,
                categorySource: "given" as const,
                problem: matched.problem,
            } satisfies CategoryResult;
        }
        if (matched.value === null) {
            return {
                category: null,
                categorySource: "given" as const,
                problem: `No ${input.kind} category matched "${directive.name}".`,
            } satisfies CategoryResult;
        }
        return {
            category: matched.value,
            categorySource: "given" as const,
            problem: null,
        } satisfies CategoryResult;
    }
    return yield* inferCategory(context, liveCategories, descriptor, currency, input.kind === "income");
});

const resolveRow = Effect.fn("McpImport.resolveRow")(function* resolveRow(
    input: ResolveInput,
    context: ResolveContext
) {
    const { accountRows, categoryRows, fallbackCurrency, now, offsetAt } = context;
    const problems: string[] = [];
    const rowId = input.rowId.trim();
    const descriptor = input.note?.trim() ?? "";

    const currency = input.currency?.trim().toUpperCase() || fallbackCurrency;
    if (!isPickableCurrency(currency)) {
        problems.push(new UnknownCurrency({ currency }).message);
    }
    const amountChecked = yield* checkedAmount(input.amount, currency);
    if (amountChecked.problem !== null) {
        problems.push(amountChecked.problem);
    }

    let date: string | null = null;
    let dateInstant: number | null = null;
    if (!input.date?.trim() && input.timestamp === undefined) {
        problems.push(new InvalidDate({ date: input.date ?? "" }).message);
    } else {
        const instantChecked = yield* checkedInstant(input, now, offsetAt);
        if (instantChecked.problem !== null) {
            problems.push(instantChecked.problem);
        }
        if (instantChecked.value !== null) {
            dateInstant = instantChecked.value;
            date = isoDay(instantChecked.value, offsetAt(instantChecked.value));
        }
    }

    const accountResult = yield* resolveAccount(input.account, accountRows);
    if (accountResult.problem !== null) {
        problems.push(accountResult.problem);
    }

    const income = input.kind === "income";
    const liveCategories = categoryRows.filter((row) => row.deletedAt === null && row.income === income);
    const categoryResult = yield* resolveCategory(input, context, liveCategories, descriptor, currency);
    if (categoryResult.problem !== null) {
        problems.push(categoryResult.problem);
    }

    const amount = amountChecked.value;
    if (problems.length > 0 || amount === null || date === null || dateInstant === null) {
        return { ok: false, problems, rowId } satisfies ResolvedFail;
    }
    const categoryName = categoryResult.category?.name ?? null;
    const row: ImportRowValue = {
        accountId: accountResult.account?.localId ?? null,
        amount,
        categoryId: categoryResult.category?.localId ?? null,
        currency,
        date,
        kind: input.kind,
        note: descriptor || categoryName || "",
        ...(input.timestamp !== undefined && { timestamp: isoTimestamp(dateInstant) }),
        rowId,
    };
    return {
        accountName: accountResult.account?.name ?? null,
        categoryName,
        categorySource: categoryResult.categorySource,
        dateInstant,
        ok: true,
        row,
    } satisfies ResolvedOk;
});

const loadLedgerIndex = (rows: readonly Doc<"transactions">[], mainCurrency: string) => {
    const index = new Map<string, Doc<"transactions">[]>();
    for (const row of rows) {
        const currency = ledgerCurrency(row.currency, mainCurrency);
        const key = `${row.income ? "income" : "expense"}|${currency}|${roundedAmount(row.amount, currency)}`;
        const list = index.get(key);
        if (list === undefined) {
            index.set(key, [row]);
        } else {
            list.push(row);
        }
    }
    return index;
};

const ledgerKey = (row: ImportRowValue) => `${row.kind}|${row.currency}|${roundedAmount(row.amount, row.currency)}`;

interface RawMatch {
    readonly distance: number;
    readonly sameMerchant: boolean;
    readonly match: ImportMatchValue;
}

const matchesFor = (
    candidate: ResolvedOk,
    earlier: readonly ResolvedOk[],
    ledger: ReadonlyMap<string, readonly Doc<"transactions">[]>,
    accountNames: ReadonlyMap<string, string>,
    offsetAt: OffsetAt,
    mainCurrency: string
): ImportMatchValue[] => {
    const raw: RawMatch[] = [];
    for (const ledgerRow of ledger.get(ledgerKey(candidate.row)) ?? []) {
        const duplicate = matchLedgerRow(candidate.row, ledgerRow, offsetAt, mainCurrency);
        if (duplicate === null) {
            continue;
        }
        const currency = ledgerCurrency(ledgerRow.currency, mainCurrency);
        const accountId = ledgerRow.accountId ?? null;
        raw.push({
            distance: duplicate.distance,
            match: {
                account: accountId === null ? null : (accountNames.get(accountId) ?? null),
                amount: roundedAmount(ledgerRow.amount, currency),
                currency,
                date: isoDay(ledgerRow.date, offsetAt(ledgerRow.date)),
                entryId: ledgerRow.localId,
                timestamp: isoTimestamp(ledgerRow.date),
                note: ledgerRow.note,
                rowId: null,
            },
            sameMerchant: duplicate.sameMerchant,
        });
    }
    for (const other of earlier) {
        const duplicate = matchBatchRow(candidate.row, other.row);
        if (duplicate === null) {
            continue;
        }
        raw.push({
            distance: duplicate.distance,
            match: {
                account: other.accountName,
                amount: other.row.amount,
                currency: other.row.currency,
                date: other.row.date,
                entryId: null,
                note: other.row.note,
                rowId: other.row.rowId,
                ...(other.row.timestamp !== undefined && { timestamp: other.row.timestamp }),
            },
            sameMerchant: duplicate.sameMerchant,
        });
    }
    raw.sort((a, b) => Number(b.sameMerchant) - Number(a.sameMerchant) || a.distance - b.distance);
    return raw.slice(0, MAX_IMPORT_MATCHES).map((item) => item.match);
};

const readLedgerRows = Effect.fn("McpImport.readLedgerRows")(function* readLedgerRows(
    db: RawReader,
    userId: string,
    dates: readonly string[],
    offsetAt: OffsetAt
) {
    if (dates.length === 0) {
        return [];
    }
    const windows = mergeLedgerWindows(dates, offsetAt);
    const batches = yield* Effect.all(
        windows.map((window) =>
            Effect.promise(() =>
                db
                    .query("transactions")
                    .withIndex("by_user_and_deletedAt_and_date", (q) =>
                        q.eq("userId", userId).eq("deletedAt", null).gte("date", window.from).lt("date", window.to)
                    )
                    .collect()
            )
        ),
        { concurrency: "unbounded" }
    );
    return batches.flat();
});

const accountNameMap = (accountRows: readonly AccountsDoc[]) =>
    new Map(accountRows.map((row) => [row.localId, row.name]));

export const previewImport = FunctionImpl.make(spec, "previewImport", (args) =>
    Effect.gen(function* run() {
        const batchProblem = batchRowsProblem(args.rows);
        if (batchProblem !== null) {
            return yield* managementError(batchProblem);
        }
        const { db } = yield* QueryCtx;
        const reader = yield* DatabaseReader;
        const { userId } = args.user;
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);
        const mainCurrency = (yield* setting(userId, "currency")) || "USD";
        const infers = args.rows.some((row) => previewCategoryDirective(row).kind === "omitted");
        const [categoryRows, accountRows, recentRows] = yield* Effect.all(
            [
                reader
                    .table(categoriesTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                reader
                    .table(accountsTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                infers ? loadMerchantMemory(db, userId) : Effect.succeed([]),
            ],
            { concurrency: "unbounded" }
        );
        const context: ResolveContext = {
            accountRows,
            categoryRows,
            fallbackCurrency: mainCurrency,
            now,
            offsetAt,
            recentRows,
            userId,
        };
        const resolved = yield* Effect.all(
            args.rows.map((input) => resolveRow(directivesFromPreview(input), context)),
            { concurrency: "unbounded" }
        );
        const resolvedRows = resolved.flatMap((item) => (item.ok ? [item] : []));
        const ledgerRows = yield* readLedgerRows(
            db,
            userId,
            resolvedRows.map((item) => item.row.date),
            offsetAt
        );
        const ledger = loadLedgerIndex(ledgerRows, mainCurrency);
        const accountNames = accountNameMap(accountRows);

        const ready: (typeof PreviewImportResult.Type)["ready"][number][] = [];
        const duplicates: (typeof PreviewImportResult.Type)["duplicates"][number][] = [];
        const unresolved: (typeof PreviewImportResult.Type)["unresolved"][number][] = [];
        const earlier: ResolvedOk[] = [];
        for (const item of resolved) {
            if (!item.ok) {
                unresolved.push({ problems: item.problems, rowId: item.rowId });
                continue;
            }
            const matches = matchesFor(item, earlier, ledger, accountNames, offsetAt, mainCurrency);
            if (matches.length > 0) {
                duplicates.push({
                    account: item.accountName,
                    category: item.categoryName,
                    categorySource: item.categorySource,
                    matches,
                    row: item.row,
                });
            } else {
                ready.push({
                    account: item.accountName,
                    category: item.categoryName,
                    categorySource: item.categorySource,
                    row: item.row,
                });
            }
            earlier.push(item);
        }
        return { duplicates, ready, unresolved };
    }).pipe(Effect.catchTags({ ManagementError: dieAsConvexError }), Effect.orDie)
);

interface PendingRow {
    readonly index: number;
    readonly input: ImportBatchRowValue;
    readonly localId: string;
    readonly rowId: string;
}

export const importEntries = FunctionImpl.make(spec, "importEntries", (args) =>
    Effect.gen(function* run() {
        const ctx = yield* MutationCtx;
        const reader = yield* DatabaseReader;
        const { userId } = args.user;
        if (!(yield* isPro(ctx, userId))) {
            return yield* new EntryNeedsPro();
        }
        yield* refuseWhileDeleting(userId);
        const key = args.idempotencyKey.trim();
        if (key.length === 0 || key.length > MAX_IMPORT_KEY) {
            return yield* managementError(`Use an idempotencyKey of 1 to ${MAX_IMPORT_KEY} characters.`);
        }
        const batchProblem = batchRowsProblem(args.rows);
        if (batchProblem !== null) {
            return yield* managementError(batchProblem);
        }
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);

        const identified = yield* Effect.all(
            args.rows.map((input) =>
                Effect.gen(function* identify() {
                    const rowId = input.rowId.trim();
                    const localId = yield* keyedLocalId(userId, importRowContent(key, input));
                    const existing = yield* reader
                        .table(transactionsTable)
                        .get("by_user_and_localId", userId, localId)
                        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
                    return { existing, input, localId, rowId };
                })
            ),
            { concurrency: "unbounded" }
        );

        const rows: ImportedRowResultValue[] = [];
        const pending: PendingRow[] = [];
        for (const [index, item] of identified.entries()) {
            if (item.existing === null) {
                pending.push({ index, input: item.input, localId: item.localId, rowId: item.rowId });
            } else {
                rows[index] = {
                    id: item.localId,
                    rowId: item.rowId,
                    status: item.existing.deletedAt === null ? "alreadyImported" : "deletedSince",
                    version: item.existing.seq,
                };
            }
        }
        if (pending.length === 0) {
            return { imported: 0, rows };
        }

        const mainCurrency = (yield* setting(userId, "currency")) || "USD";
        const [categoryRows, accountRows] = yield* Effect.all(
            [
                reader
                    .table(categoriesTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                reader
                    .table(accountsTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
            ],
            { concurrency: "unbounded" }
        );
        const context: ResolveContext = {
            accountRows,
            categoryRows,
            fallbackCurrency: mainCurrency,
            now,
            offsetAt,
            recentRows: [],
            userId,
        };
        const validated = yield* Effect.all(
            pending.map((item) =>
                resolveRow(directivesFromImport(item.input), context).pipe(
                    Effect.map((resolved) => ({ item, resolved }))
                )
            ),
            { concurrency: "unbounded" }
        );
        const invalid = validated.flatMap(({ resolved }) => (resolved.ok ? [] : [resolved]));
        if (invalid.length > 0) {
            return yield* managementError(validationProblemMessage(invalid));
        }
        const readyPending = validated.flatMap(({ item, resolved }) => (resolved.ok ? [{ item, resolved }] : []));

        const ledgerRows = yield* readLedgerRows(
            ctx.db,
            userId,
            readyPending.map(({ resolved }) => resolved.row.date),
            offsetAt
        );
        const ledger = loadLedgerIndex(ledgerRows, mainCurrency);
        const accountNames = accountNameMap(accountRows);
        const earlier: ResolvedOk[] = [];
        const flagged: string[] = [];
        // An approved duplicate must not flag the row it repeats, whichever comes first in the batch.
        const unapproved = readyPending.filter(({ item }) => item.input.allowDuplicate !== true);
        for (const { item, resolved } of unapproved) {
            if (matchesFor(resolved, earlier, ledger, accountNames, offsetAt, mainCurrency).length > 0) {
                flagged.push(item.rowId);
            }
            earlier.push(resolved);
        }
        if (flagged.length > 0) {
            return yield* managementError(duplicateRefusalMessage(flagged));
        }

        const lookup = yield* writeRates();
        const counter = yield* seqCounter(userId);
        let { nextSeq } = counter;
        const dates: number[] = [];
        const filed: FiledEntry[] = [];
        for (const { item, resolved } of readyPending) {
            const version = nextSeq;
            nextSeq += 1;
            const { row } = resolved;
            const stored = yield* insertEntryRow({
                accountId: row.accountId,
                amount: row.amount,
                categoryId: row.categoryId,
                categoryName: resolved.categoryName,
                currency: row.currency,
                date: resolved.dateInstant,
                details: null,
                income: row.kind === "income",
                localId: item.localId,
                look: ruleLook(null),
                lookup,
                note: row.note,
                now,
                offsetAt,
                seq: version,
                userId,
            });
            dates.push(resolved.dateInstant);
            filed.push({
                accountId: stored.accountId,
                amount: stored.amount,
                categoryId: stored.categoryId,
                currency: stored.currency,
                date: resolved.dateInstant,
                income: stored.income,
                localId: item.localId,
                note: stored.note,
                updatedAt: now,
            });
            rows[item.index] = {
                id: item.localId,
                rowId: item.rowId,
                status: "imported",
                version,
            };
        }
        yield* counter.advanceTo(nextSeq);
        yield* scheduleCellRefresh(userId, counter.cells, dates);
        yield* emitEntriesFiled(userId, filed, now);
        yield* scheduleBudgetAlertCheck(userId);
        return { imported: readyPending.length, rows };
    }).pipe(
        Effect.catchTags({
            AccountDeleting: dieAsConvexError,
            EntryNeedsPro: dieAsConvexError,
            ManagementError: dieAsConvexError,
        }),
        Effect.orDie
    )
);
