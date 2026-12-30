import type { Cursor } from "@confect/core";
import { toAccountKind } from "@outlayr/money/account-kind";
import { isUsdValued } from "@outlayr/money/currency";
import { merchantNote } from "@outlayr/money/entry-row";
import { schedulesOf } from "@outlayr/money/installment-books";
import { COUNTED_WHOLE, purchaseDaysBefore } from "@outlayr/money/installments-by-month";
import type { SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import {
    accountBalances as accountBalancesFrom,
    balancesAtCheck,
    budgetStatus as budgetStatusFrom,
    recentTransactions as recentTransactionsFrom,
    spendingSummary as spendingSummaryFrom,
    statementSummary,
    upcomingCharges as upcomingChargesFrom,
} from "@outlayr/money/ledger-view";
import {
    DAY_MS,
    fallbackZone,
    isoDay,
    ledgerZoneName,
    monthWindow,
    utcDayStart,
    zoneOffsets,
} from "@outlayr/money/ledger-zone";
import { P2P_QUOTE, P2P_RATE_TYPES } from "@outlayr/money/rates";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { partsByEntry, rowsWithin } from "@outlayr/money/split";
import { transactionsToCsv } from "@outlayr/money/transaction-csv";
import type { ExportableTransaction } from "@outlayr/money/transaction-csv";
import { borrowRates, buildRateTable, limitQuotes } from "@outlayr/money/valuation";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import type { AccountsDoc, TransactionTagsDoc } from "./_generated/docs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import appMetaTable from "./_generated/tables/appMeta";
import budgetsTable from "./_generated/tables/budgets";
import categoriesTable from "./_generated/tables/categories";
import exchangeRatesTable from "./_generated/tables/exchangeRates";
import installmentAllocationsTable from "./_generated/tables/installmentAllocations";
import installmentPlansTable from "./_generated/tables/installmentPlans";
import installmentsTable from "./_generated/tables/installments";
import mainBudgetTable from "./_generated/tables/mainBudget";
import outsideMovesTable from "./_generated/tables/outsideMoves";
import outsidePaymentsTable from "./_generated/tables/outsidePayments";
import tagsTable from "./_generated/tables/tags";
import transactionsTable from "./_generated/tables/transactions";
import transactionSplitsTable from "./_generated/tables/transactionSplits";
import transactionTagsTable from "./_generated/tables/transactionTags";
import transfersTable from "./_generated/tables/transfers";
import { budgetReadFrom } from "./lib/budgetReadFrom";
import { dieAsConvexError } from "./lib/convexError";
import { filedDay, isoTimestamp } from "./lib/mcpTimestamp";
import { tagKey } from "./mcpEntries";
import { EXPORT_ROW_LIMIT, InvalidExportRange, NoCardStatement, SCAN_WINDOW } from "./mcpLedger";
import spec from "./mcpLedger.spec";

export const setting = Effect.fn("McpLedger.setting")(function* setting(userId: string, key: string) {
    const reader = yield* DatabaseReader;
    const row = yield* reader
        .table(appMetaTable)
        .get("by_user_and_key", userId, key)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    return row?.value ?? null;
});

export const zoneName = Effect.fn("McpLedger.zoneName")(function* zoneName(userId: string) {
    const [homeTimeZone, timeZone] = yield* Effect.all([setting(userId, "homeTimeZone"), setting(userId, "timeZone")]);
    return ledgerZoneName(homeTimeZone, timeZone);
});

export const zoneOffset = Effect.fn("McpLedger.zoneOffset")(function* zoneOffset(userId: string, now: number) {
    const name = yield* zoneName(userId);
    const zone = name === null ? null : zoneOffsets(name);
    if (zone !== null) {
        return zone;
    }
    const reader = yield* DatabaseReader;
    const latest = yield* reader
        .table(transactionsTable)
        .index(
            "by_user_and_deletedAt_and_date",
            (q) => q.eq("userId", userId).eq("deletedAt", null).lte("date", now),
            "desc"
        )
        .first();
    return fallbackZone(Option.getOrUndefined(latest)?.day);
});

export const ratesIn = Effect.fn("McpLedger.ratesIn")(function* ratesIn(...codes: string[]) {
    const reader = yield* DatabaseReader;
    const requested = new Set(codes);
    // Any entry can be in a pegged coin, whatever the accounts hold, so VES always brings its P2P rows.
    const p2pTypes = requested.has(P2P_QUOTE) ? Object.values(P2P_RATE_TYPES) : [];
    const indices = [...requested].filter((code) => !isUsdValued(code));
    const [rows, p2pRows] = yield* Effect.all(
        [
            Effect.all(
                indices.map((code) =>
                    reader
                        .table(exchangeRatesTable)
                        .index("by_quote_and_rateType_and_date", (q) => q.eq("quote", code).eq("rateType", "official"))
                        .collect()
                ),
                { concurrency: "unbounded" }
            ),
            Effect.all(
                p2pTypes.map((rateType) =>
                    reader
                        .table(exchangeRatesTable)
                        .index("by_quote_and_rateType_and_date", (q) =>
                            q.eq("quote", P2P_QUOTE).eq("rateType", rateType)
                        )
                        .collect()
                ),
                { concurrency: "unbounded" }
            ),
        ],
        { concurrency: "unbounded" }
    );
    return buildRateTable(rows.flat(), p2pRows.flat());
});

const lookup = <Row, E>(read: (localId: string) => Effect.Effect<Row | null, E>, localIds: readonly string[]) =>
    Effect.all(
        [...new Set(localIds)].map((localId) => read(localId)),
        { concurrency: "unbounded" }
    ).pipe(Effect.map((rows) => rows.filter((row): row is Row => row !== null)));

export const recentTransactionsOf = Effect.fn("McpLedger.recentTransactions")(function* recentTransactions(
    userId: string,
    { limit }: { readonly limit?: number | undefined } = {}
) {
    const reader = yield* DatabaseReader;
    const timeZone = yield* zoneName(userId);
    const now = yield* Clock.currentTimeMillis;
    const transactions = yield* reader
        .table(transactionsTable)
        .index("by_user_and_seq", (q) => q.eq("userId", userId), "desc")
        .take(SCAN_WINDOW);
    const shown = new Set(
        recentTransactionsFrom({ accounts: [], categories: [], transactions }, { limit, now, timeZone }).map(
            (row) => row.id
        )
    );
    const picked = transactions.filter((row) => shown.has(row.localId));
    const readCategories = (localId: string) =>
        reader
            .table(categoriesTable)
            .get("by_user_and_localId", userId, localId)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    const readAccounts = (localId: string) =>
        reader
            .table(accountsTable)
            .get("by_user_and_localId", userId, localId)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    const [categories, accounts] = yield* Effect.all(
        [
            lookup(
                readCategories,
                picked.flatMap((row) => (row.categoryId ? [row.categoryId] : []))
            ),
            lookup(
                readAccounts,
                picked.flatMap((row) => (row.accountId ? [row.accountId] : []))
            ),
        ],
        { concurrency: "unbounded" }
    );
    const rows = recentTransactionsFrom({ accounts, categories, transactions: picked }, { limit, now, timeZone });
    const seqById = new Map(picked.map((row) => [row.localId, row.seq]));
    return rows.map((row) => ({ ...row, version: seqById.get(row.id) ?? 0 }));
}, Effect.orDie);

const MAX_SEARCH_LIMIT = 200;
const DEFAULT_SEARCH_LIMIT = 50;

const categoryScope = (categories: readonly { localId: string; parentId: string | null }[], root: string) => {
    const ids = new Set([root]);
    let grew = true;
    while (grew) {
        grew = false;
        for (const row of categories) {
            if (row.parentId !== null && ids.has(row.parentId) && !ids.has(row.localId)) {
                ids.add(row.localId);
                grew = true;
            }
        }
    }
    return ids;
};

export const searchTransactionsOf = Effect.fn("McpLedger.searchTransactions")(function* searchTransactions(
    userId: string,
    {
        accountId,
        categoryId,
        cursor,
        from,
        kind,
        limit,
        maxAmount,
        minAmount,
        query,
        tag,
        to,
    }: {
        readonly accountId?: string | undefined;
        readonly categoryId?: string | undefined;
        readonly cursor?: Cursor.Cursor | undefined;
        readonly from?: string | undefined;
        readonly kind?: "expense" | "income" | undefined;
        readonly limit?: number | undefined;
        readonly maxAmount?: number | undefined;
        readonly minAmount?: number | undefined;
        readonly query?: string | undefined;
        readonly tag?: string | undefined;
        readonly to?: string | undefined;
    } = {}
) {
    const reader = yield* DatabaseReader;
    const timeZone = yield* zoneName(userId);
    const zone = timeZone === null ? null : zoneOffsets(timeZone);
    const numItems = Number.isFinite(limit)
        ? Math.max(1, Math.min(MAX_SEARCH_LIMIT, Math.trunc(limit ?? DEFAULT_SEARCH_LIMIT)))
        : DEFAULT_SEARCH_LIMIT;
    const [categories, accounts, tags] = yield* Effect.all(
        [
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(tagsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const liveTags = tags.filter((row) => row.deletedAt === null && row.name !== "");
    const tagNames = new Map(liveTags.map((row) => [row.localId, row.name]));
    const wantedTag = tag === undefined ? null : tagKey(tag);
    const tagId = wantedTag === null ? null : (liveTags.find((row) => tagKey(row.name) === wantedTag)?.localId ?? null);
    const categoryIds = categoryId === undefined ? null : categoryScope(categories, categoryId);
    const categoryNames = new Map(categories.map((row) => [row.localId, row.name]));
    const accountNames = new Map(accounts.map((row) => [row.localId, row.name]));
    const term = query?.trim().toLowerCase() ?? "";
    const fromMs = from === undefined ? Number.NaN : Date.parse(from);
    const toMs = to === undefined ? Number.NaN : Date.parse(to);
    const { page, isDone, continueCursor } = yield* reader
        .table(transactionsTable)
        .index(
            "by_user_and_deletedAt_and_date",
            (q) => {
                const live = q.eq("userId", userId).eq("deletedAt", null);
                // A day slack either side covers any zone offset; the exact day check runs per row below.
                const after = Number.isNaN(fromMs) ? live : live.gte("date", fromMs - DAY_MS);
                return Number.isNaN(toMs) ? after : after.lt("date", toMs + 2 * DAY_MS);
            },
            "desc"
        )
        .paginate({ cursor: cursor ?? null, numItems });
    const candidates = page.flatMap((row) => {
        const date = filedDay(row, zone);
        if (term !== "" && !row.note.toLowerCase().includes(term)) {
            return [];
        }
        if (categoryIds !== null && (row.categoryId === null || !categoryIds.has(row.categoryId))) {
            return [];
        }
        if (accountId !== undefined && row.accountId !== accountId) {
            return [];
        }
        if (from !== undefined && date < from) {
            return [];
        }
        if (to !== undefined && date > to) {
            return [];
        }
        const amount = Math.abs(row.amount);
        if (minAmount !== undefined && amount < minAmount) {
            return [];
        }
        if (maxAmount !== undefined && amount > maxAmount) {
            return [];
        }
        if (kind !== undefined && row.income !== (kind === "income")) {
            return [];
        }
        return [{ date, row }];
    });
    const candidateLinks: readonly (readonly TransactionTagsDoc[])[] = yield* Effect.all(
        candidates.map(({ row }) =>
            reader
                .table(transactionTagsTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", row.localId))
                .collect()
        ),
        { concurrency: "unbounded" }
    );
    const linksByEntry = new Map(candidates.map(({ row }, index) => [row.localId, candidateLinks[index] ?? []]));
    const entries = candidates.flatMap(({ date, row }) => {
        const category = row.categoryId ? (categoryNames.get(row.categoryId) ?? null) : null;
        const links = linksByEntry.get(row.localId) ?? [];
        if (tagId === null && tag !== undefined) {
            return [];
        }
        if (tagId !== null && !links.some((link) => link.deletedAt === null && link.tagId === tagId)) {
            return [];
        }
        const entryTags = links
            .filter((link) => link.deletedAt === null && tagNames.has(link.tagId))
            .map((link) => tagNames.get(link.tagId) ?? "")
            .toSorted((a, b) => tagKey(a).localeCompare(tagKey(b)));
        return [
            {
                account: row.accountId ? (accountNames.get(row.accountId) ?? null) : null,
                accountId: row.accountId ?? null,
                amount: row.amount,
                category,
                categoryId: row.categoryId,
                currency: row.currency,
                date,
                id: row.localId,
                kind: row.income ? ("income" as const) : ("expense" as const),
                note: merchantNote(row, category),
                tags: entryTags,
                timestamp: isoTimestamp(row.date),
                version: row.seq,
            },
        ];
    });
    return { entries, nextCursor: isDone ? null : continueCursor };
}, Effect.orDie);

export const ledgerClock = Effect.fn("McpLedger.ledgerClock")(function* ledgerClock(userId: string) {
    const now = yield* Clock.currentTimeMillis;
    return { now, offsetAt: yield* zoneOffset(userId, now) };
});

/** The installments each purchase counts by; none while the person keeps purchases whole. */
export const spendingSchedules = Effect.fn("McpLedger.spendingSchedules")(function* spendingSchedules(userId: string) {
    if ((yield* setting(userId, "installmentsByMonth")) !== "true") {
        return COUNTED_WHOLE;
    }
    const reader = yield* DatabaseReader;
    const [accounts, installmentPlans, installments] = yield* Effect.all(
        [
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(installmentPlansTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(installmentsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const transactions = yield* lookup(
        (localId) =>
            reader
                .table(transactionsTable)
                .get("by_user_and_localId", userId, localId)
                .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) })),
        installmentPlans.filter((plan) => plan.deletedAt === null).map((plan) => plan.transactionId)
    );
    return schedulesOf({ accounts, installmentPlans, installments, transactions }, true);
});

/** The older entries a read from `from` on needs for the installments due in it. */
export const purchasesBefore = Effect.fn("McpLedger.purchasesBefore")(function* purchasesBefore(
    userId: string,
    from: number,
    schedules: SchedulesByPurchase
) {
    const reader = yield* DatabaseReader;
    const days = Number.isFinite(from) ? purchaseDaysBefore(from, schedules) : [];
    const rows = yield* Effect.all(
        days.map((day) =>
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q
                        .eq("userId", userId)
                        .eq("deletedAt", null)
                        .gte("date", day)
                        .lt("date", Math.min(day + DAY_MS, from))
                )
                .collect()
        ),
        { concurrency: "unbounded" }
    );
    return rows.flat();
});

export const spendingSummaryOf = Effect.fn("McpLedger.spendingSummary")(function* spendingSummary(
    userId: string,
    { monthsAgo = 0 }: { readonly monthsAgo?: number | undefined } = {}
) {
    const reader = yield* DatabaseReader;
    const currency = (yield* setting(userId, "currency")) ?? "USD";
    const firstDayOfMonth = Number(yield* setting(userId, "firstDayOfMonth")) || 1;
    const clock = yield* ledgerClock(userId);
    const window = monthWindow(clock.now, clock.offsetAt, firstDayOfMonth, Math.max(0, Math.trunc(monthsAgo)));
    const schedules = yield* spendingSchedules(userId);
    const from = utcDayStart(window.start);
    const [recent, older, transactionSplits, categories, rates] = yield* Effect.all(
        [
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q
                        .eq("userId", userId)
                        .eq("deletedAt", null)
                        .gte("date", from)
                        .lt("date", utcDayStart(window.end - 1) + DAY_MS)
                )
                .collect(),
            purchasesBefore(userId, from, schedules),
            reader
                .table(transactionSplitsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            ratesIn(currency),
        ],
        { concurrency: "unbounded" }
    );
    const transactions = [...older, ...recent];
    return spendingSummaryFrom(
        { categories, schedules, transactionSplits, transactions },
        { currency, firstDayOfMonth, timeZone: null },
        rates,
        clock,
        monthsAgo
    );
}, Effect.orDie);

const trendMonths = (months: number | undefined) =>
    Number.isFinite(months) ? Math.max(1, Math.min(24, Math.trunc(months ?? 6))) : 6;

export const spendingTrendOf = Effect.fn("McpLedger.spendingTrend")(function* spendingTrend(
    userId: string,
    { categoryId, months }: { readonly categoryId?: string | undefined; readonly months?: number | undefined } = {}
) {
    const reader = yield* DatabaseReader;
    const currency = (yield* setting(userId, "currency")) ?? "USD";
    const firstDayOfMonth = Number(yield* setting(userId, "firstDayOfMonth")) || 1;
    const clock = yield* ledgerClock(userId);
    const count = trendMonths(months);
    const oldest = monthWindow(clock.now, clock.offsetAt, firstDayOfMonth, count - 1);
    const newest = monthWindow(clock.now, clock.offsetAt, firstDayOfMonth, 0);
    const schedules = yield* spendingSchedules(userId);
    const from = utcDayStart(oldest.start);
    const [recent, older, transactionSplits, categories, rates] = yield* Effect.all(
        [
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q
                        .eq("userId", userId)
                        .eq("deletedAt", null)
                        .gte("date", from)
                        .lt("date", utcDayStart(newest.end - 1) + DAY_MS)
                )
                .collect(),
            purchasesBefore(userId, from, schedules),
            reader
                .table(transactionSplitsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            ratesIn(currency),
        ],
        { concurrency: "unbounded" }
    );
    const transactions = [...older, ...recent];
    const scope =
        categoryId === undefined
            ? null
            : categoryScope(
                  categories.filter((row) => row.deletedAt === null),
                  categoryId
              );
    const within = scope === null ? undefined : (id: string | null) => id !== null && scope.has(id);
    // By installment the scope applies after the cut. Otherwise it applies before the rates, as it always has.
    const books =
        schedules.size > 0
            ? { transactionSplits, transactions, ...(within && { within }) }
            : {
                  transactionSplits: [],
                  transactions: within
                      ? rowsWithin(transactions, partsByEntry(transactionSplits), (row) => row.localId, within)
                      : transactions,
              };
    const monthsOf = [];
    for (let monthsAgo = count - 1; monthsAgo >= 0; monthsAgo -= 1) {
        const view = spendingSummaryFrom(
            { categories, schedules, ...books },
            { currency, firstDayOfMonth, timeZone: null },
            rates,
            clock,
            monthsAgo
        );
        monthsOf.push({
            earned: view.income,
            exact: view.exact,
            month: view.from.slice(0, 7),
            spent: view.spent,
        });
    }
    return { currency, months: monthsOf };
}, Effect.orDie);

const historyMonths = (months: number | undefined) =>
    Number.isFinite(months) ? Math.max(1, Math.min(24, Math.trunc(months ?? 12))) : 12;

export const netWorthHistoryOf = Effect.fn("McpLedger.netWorthHistory")(function* netWorthHistory(
    userId: string,
    { months }: { readonly months?: number | undefined } = {}
) {
    const reader = yield* DatabaseReader;
    const currency = (yield* setting(userId, "currency")) ?? "USD";
    const firstDayOfMonth = Number(yield* setting(userId, "firstDayOfMonth")) || 1;
    const clock = yield* ledgerClock(userId);
    const count = historyMonths(months);
    const [accounts, transactions, transfers, installmentPlans, outsidePayments, outsideMoves] = yield* Effect.all(
        [
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                .collect(),
            reader
                .table(transfersTable)
                .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                .collect(),
            reader
                .table(installmentPlansTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(outsidePaymentsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(outsideMovesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const rates = yield* ratesIn(
        currency,
        ...accounts.filter((row) => row.deletedAt === null).map((row) => row.currency)
    );
    const books = { accounts, installmentPlans, outsideMoves, outsidePayments, transactions, transfers };
    const monthsOf = [];
    for (let monthsAgo = count - 1; monthsAgo >= 0; monthsAgo -= 1) {
        const window = monthWindow(clock.now, clock.offsetAt, firstDayOfMonth, monthsAgo);
        const now = monthsAgo === 0 ? clock.now : window.end - 1;
        const day = isoDay(now, clock.offsetAt(now));
        // Like the app's net worth chart, a past month leaves out an account opened after it.
        const opened =
            monthsAgo === 0
                ? accounts
                : accounts.filter(
                      (row) =>
                          row.initialBalance === 0 ||
                          isoDay(row.initialBalanceDate, clock.offsetAt(row.initialBalanceDate)) <= day
                  );
        const view = accountBalancesFrom({ ...books, accounts: opened }, currency, rates, {
            now,
            offsetAt: clock.offsetAt,
        });
        monthsOf.push({
            exact: view.accounts.every((row) => row.exact),
            month: window.from.slice(0, 7),
            net: view.net,
            owed: view.owed,
            owned: view.owned,
        });
    }
    return { currency, months: monthsOf };
}, Effect.orDie);

export function accountSettings(
    row: Pick<
        AccountsDoc,
        "creditLimit" | "statementDay" | "paymentDay" | "customColor" | "emoji" | "icon" | "imageKey"
    >
) {
    const { customColor: color, emoji, icon, imageKey } = row;
    return {
        artwork:
            color === null && emoji === null && icon === null && imageKey === null
                ? null
                : { color, emoji, icon, imageKey },
        creditLimit: row.creditLimit ?? null,
        paymentDay: row.paymentDay ?? null,
        statementDay: row.statementDay ?? null,
    };
}

export const accountBalancesOf = Effect.fn("McpLedger.accountBalances")(function* accountBalances(userId: string) {
    const reader = yield* DatabaseReader;
    const currency = (yield* setting(userId, "currency")) ?? "USD";
    const clock = yield* ledgerClock(userId);
    const [accounts, transactions, transfers, installmentPlans, outsidePayments, outsideMoves] = yield* Effect.all(
        [
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).lte("date", clock.now)
                )
                .collect(),
            reader
                .table(transfersTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).lte("date", clock.now)
                )
                .collect(),
            reader
                .table(installmentPlansTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(outsidePaymentsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(outsideMovesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const rates = yield* ratesIn(
        currency,
        ...accounts.filter((row) => row.deletedAt === null).map((row) => row.currency)
    );
    const books = { accounts, installmentPlans, outsideMoves, outsidePayments, transactions, transfers };
    const balances = accountBalancesFrom(books, currency, rates, clock);
    const atCheck = balancesAtCheck(books, rates, clock.now);
    const byId = new Map(accounts.map((row) => [row.localId, row]));
    return {
        ...balances,
        accounts: balances.accounts.map((account) => {
            const row = byId.get(account.id);
            if (!row) {
                throw new Error("Balance has no matching account.");
            }
            return {
                ...account,
                ...accountSettings(row),
                balanceAtCheck: atCheck.get(account.id) ?? null,
                checkedAt: row.checkedAt == null ? null : isoTimestamp(row.checkedAt),
                version: row.seq,
            };
        }),
    };
}, Effect.orDie);

export const cardStatementOf = Effect.fn("McpLedger.cardStatement")(function* cardStatement(
    userId: string,
    accountId: string
) {
    const reader = yield* DatabaseReader;
    const account = yield* reader
        .table(accountsTable)
        .get("by_user_and_localId", userId, accountId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    if (account === null || account.deletedAt !== null || (account.archivedAt ?? null) !== null) {
        return yield* new NoCardStatement({
            message: "No open account has that ID. Use a liability account's `id` from account_balances.",
        });
    }
    if (toAccountKind(account.kind) !== "liability" || (account.loanTermMonths ?? null) !== null) {
        return yield* new NoCardStatement({
            message: "Only a card has statements: a liability account that is not a loan.",
        });
    }
    const { paymentDay, statementDay } = account;
    if (paymentDay == null || statementDay == null) {
        return yield* new NoCardStatement({
            message:
                "This account has no statement day and payment day, so Outlayr has no statement for it. The user can set both on the account in Outlayr.",
        });
    }
    const clock = yield* ledgerClock(userId);
    const [
        cardTransactions,
        transfers,
        installmentPlans,
        installments,
        installmentAllocations,
        outsidePayments,
        outsideMoves,
        rates,
    ] = yield* Effect.all(
        [
            reader
                .table(transactionsTable)
                .index("by_user_and_accountId_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("accountId", accountId).eq("deletedAt", null).lte("date", clock.now)
                )
                .collect(),
            reader
                .table(transfersTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).lte("date", clock.now)
                )
                .collect(),
            reader
                .table(installmentPlansTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(installmentsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(installmentAllocationsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(outsidePaymentsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(outsideMovesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            ratesIn(account.currency),
        ],
        { concurrency: "unbounded" }
    );
    // A plan still uses its purchase date if the purchase moved to another account.
    const missingPurchases = new Set(
        installmentPlans
            .filter((plan) => plan.accountId === accountId && plan.deletedAt === null)
            .map((plan) => plan.transactionId)
    );
    for (const row of cardTransactions) {
        if (missingPurchases.size === 0) {
            break;
        }
        missingPurchases.delete(row.localId);
    }
    let transactions = cardTransactions;
    if (missingPurchases.size > 0) {
        const purchases = yield* lookup(
            (id) =>
                reader
                    .table(transactionsTable)
                    .get("by_user_and_localId", userId, id)
                    .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) })),
            [...missingPurchases]
        );
        transactions = [
            ...cardTransactions,
            ...purchases.filter((row) => row.deletedAt === null && row.date <= clock.now),
        ];
    }
    return {
        accountId,
        basis: "ledger-derived, not bank-confirmed" as const,
        name: account.name,
        ...statementSummary(
            {
                installmentAllocations,
                installmentPlans,
                installments,
                outsideMoves,
                outsidePayments,
                transactions,
                transfers,
            },
            account,
            { paymentDay, statementDay, statementDue: account.statementDue ?? null },
            rates,
            clock
        ),
    };
});

export const budgetStatusOf = Effect.fn("McpLedger.budgetStatus")(function* budgetStatus(
    userId: string,
    budgetId?: string
) {
    const reader = yield* DatabaseReader;
    const currency = (yield* setting(userId, "currency")) ?? "USD";
    const clock = yield* ledgerClock(userId);
    const [allMain, allBudgets, categories] = yield* Effect.all(
        [
            reader
                .table(mainBudgetTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(budgetsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const budgets = budgetId === undefined ? allBudgets : allBudgets.filter((row) => row.localId === budgetId);
    const mainBudget = budgetId === undefined ? allMain : allMain.filter((row) => row.localId === budgetId);
    const main = mainBudget.find((row) => row.deletedAt === null) ?? null;
    const from = budgetReadFrom(budgets, main, clock.offsetAt, clock.now);
    const borrowed = limitQuotes([...mainBudget, ...budgets].filter((row) => row.deletedAt === null));
    // A repeated wall time can put the first matching expense on the previous UTC day.
    const since = from === null ? null : from - DAY_MS;
    const schedules = since === null ? COUNTED_WHOLE : yield* spendingSchedules(userId);
    const [rates, recent, older, transactionSplits] = yield* Effect.all(
        [
            ratesIn(currency, ...borrowed),
            since === null
                ? Effect.succeed([])
                : reader
                      .table(transactionsTable)
                      .index("by_user_and_deletedAt_and_date", (q) => {
                          const live = q.eq("userId", userId).eq("deletedAt", null);
                          return (Number.isFinite(since) ? live.gte("date", since) : live).lte("date", clock.now);
                      })
                      .collect(),
            since === null ? Effect.succeed([]) : purchasesBefore(userId, since, schedules),
            from === null
                ? Effect.succeed([])
                : reader
                      .table(transactionSplitsTable)
                      .index("by_user_and_seq", (q) => q.eq("userId", userId))
                      .collect(),
        ],
        { concurrency: "unbounded" }
    );
    return budgetStatusFrom(
        {
            budgets,
            categories,
            mainBudget,
            schedules,
            transactionSplits,
            transactions: [...older, ...recent],
        },
        currency,
        borrowRates(rates, borrowed),
        clock
    );
}, Effect.orDie);

export const upcomingChargesOf = Effect.fn("McpLedger.upcomingCharges")(function* upcomingCharges(userId: string) {
    const reader = yield* DatabaseReader;
    const currency = (yield* setting(userId, "currency")) ?? "USD";
    const clock = yield* ledgerClock(userId);
    const [recurring, future, categories, rates] = yield* Effect.all(
        [
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_recurringType", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).gt("recurringType", RECURRING_TYPE.none)
                )
                .collect(),
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_date", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).gt("date", clock.now)
                )
                .collect(),
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            ratesIn(currency),
        ],
        { concurrency: "unbounded" }
    );
    // A future recurring entry is in both reads.
    const transactions = [...new Map([...recurring, ...future].map((row) => [row._id, row])).values()];
    return upcomingChargesFrom({ categories, transactions }, currency, rates, clock);
}, Effect.orDie);

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const validDay = (day: string) =>
    ISO_DAY.test(day) && !Number.isNaN(Date.parse(day)) && new Date(Date.parse(day)).toISOString().slice(0, 10) === day;

export const exportCsvOf = Effect.fn("McpLedger.exportCsv")(function* exportCsv(
    userId: string,
    { from, to }: { readonly from: string; readonly to: string },
    limit = EXPORT_ROW_LIMIT
) {
    const low = from.trim();
    const high = to.trim();
    if (!validDay(low) || !validDay(high) || low > high) {
        return yield* new InvalidExportRange({ message: "Use YYYY-MM-DD dates with from on or before to." });
    }
    const reader = yield* DatabaseReader;
    const timeZone = yield* zoneName(userId);
    const zone = timeZone === null ? null : zoneOffsets(timeZone);
    const ledgerCurrency = (yield* setting(userId, "currency")) ?? "USD";
    // A changed ledger zone can put an original filing day outside today's local midnight bounds.
    const startMs = Date.parse(low) - DAY_MS;
    const endMs = Date.parse(high) + 2 * DAY_MS;
    const [categories, rows] = yield* Effect.all(
        [
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(transactionsTable)
                .index(
                    "by_user_and_deletedAt_and_date",
                    (q) => q.eq("userId", userId).eq("deletedAt", null).gte("date", startMs).lt("date", endMs),
                    "desc"
                )
                .stream()
                .pipe(
                    Stream.filter((row) => {
                        const day = filedDay(row, zone);
                        return day >= low && day <= high;
                    }),
                    Stream.take(limit + 1),
                    Stream.runCollect
                ),
        ],
        { concurrency: "unbounded" }
    );
    const categoryNames = new Map(
        categories.filter((row) => row.deletedAt === null).map((row) => [row.localId, row.name])
    );
    const picked: ExportableTransaction[] = rows.slice(0, limit).map((row) => ({
        amount: row.amount,
        categoryName: row.categoryId ? (categoryNames.get(row.categoryId) ?? null) : null,
        currency: row.currency,
        date: new Date(row.date),
        exchangeRate: row.exchangeRate ?? null,
        exchangeRateType: row.exchangeRateType ?? null,
        income: row.income,
        note: row.note,
    }));
    return {
        csv: transactionsToCsv(picked, ledgerCurrency),
        rows: picked.length,
        truncated: rows.length > limit,
    };
});

const recentTransactions = FunctionImpl.make(spec, "recentTransactions", ({ user, ...args }) =>
    recentTransactionsOf(user.userId, args)
);

const spendingSummary = FunctionImpl.make(spec, "spendingSummary", ({ user, ...args }) =>
    spendingSummaryOf(user.userId, args)
);

const accountBalances = FunctionImpl.make(spec, "accountBalances", ({ user }) =>
    accountBalancesOf(user.userId).pipe(
        Effect.map((view) => ({
            ...view,
            accounts: view.accounts.map(({ exactInOwnCurrency: _own, ...account }) => account),
        }))
    )
);

const cardStatement = FunctionImpl.make(spec, "cardStatement", ({ accountId, user }) =>
    cardStatementOf(user.userId, accountId).pipe(Effect.catchTags({ NoCardStatement: dieAsConvexError }), Effect.orDie)
);

const budgetStatus = FunctionImpl.make(spec, "budgetStatus", ({ user }) => budgetStatusOf(user.userId));

const utcOffsetLabel = (offsetMs: number) => {
    const minutes = Math.abs(Math.round(offsetMs / 60_000));
    const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
    return `${offsetMs < 0 ? "-" : "+"}${hours}:${String(minutes % 60).padStart(2, "0")}`;
};

const ledgerDay = FunctionImpl.make(spec, "ledgerDay", ({ user }) =>
    Effect.gen(function* today() {
        const { now, offsetAt } = yield* ledgerClock(user.userId);
        const offsetMs = offsetAt(now);
        return {
            timeZone: yield* zoneName(user.userId),
            today: isoDay(now, offsetMs),
            utcOffset: utcOffsetLabel(offsetMs),
        };
    }).pipe(Effect.orDie)
);

const upcomingCharges = FunctionImpl.make(spec, "upcomingCharges", ({ user }) => upcomingChargesOf(user.userId));

const searchTransactions = FunctionImpl.make(spec, "searchTransactions", ({ user, ...args }) =>
    searchTransactionsOf(user.userId, args)
);

const exportCsv = FunctionImpl.make(spec, "exportCsv", ({ user, ...args }) =>
    exportCsvOf(user.userId, args).pipe(Effect.catchTags({ InvalidExportRange: dieAsConvexError }), Effect.orDie)
);

const spendingTrend = FunctionImpl.make(spec, "spendingTrend", ({ user, ...args }) =>
    spendingTrendOf(user.userId, args)
);

const netWorthHistory = FunctionImpl.make(spec, "netWorthHistory", ({ user, ...args }) =>
    netWorthHistoryOf(user.userId, args)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(ledgerDay),
    Layer.provide(recentTransactions),
    Layer.provide(spendingSummary),
    Layer.provide(accountBalances),
    Layer.provide(cardStatement),
    Layer.provide(budgetStatus),
    Layer.provide(upcomingCharges),
    Layer.provide(searchTransactions),
    Layer.provide(exportCsv),
    Layer.provide(spendingTrend),
    Layer.provide(netWorthHistory),
    GroupImpl.finalize
);
