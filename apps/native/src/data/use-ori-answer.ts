import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import { accountBalance } from "@outlayr/money/account-balance";
import { and, getTableColumns, gt, gte, isNull, lte, or } from "drizzle-orm";

import type { Database } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import { leftPerDay } from "@/domain/budget-math";
import type { CategoryMeta } from "@/domain/insights";
import { buildMeasureAnswer, findAccount, findCategory, resolveOriWindow } from "@/domain/ori-answer";
import type { OriMeasureAnswer, OriMeasureSubject } from "@/domain/ori-answer";
import { useLanguage } from "@/i18n/context";

import { useAccounts, useOpenAccounts, useOverviewOf } from "./accounts";
import { useExpenseContributions, useMainBudget, usePerCategoryBudgets } from "./budgets";
import { goesWithPendingDelete } from "./card-fees-core";
import { kept } from "./deletion-plan";
import { useLiveQuery } from "./live-query";
import { useUpcomingTransactions } from "./log-filtered";
import { buildUpcomingAnswer } from "./ori-upcoming";
import type { OriUpcomingAnswer } from "./ori-upcoming";
import { usePaymentDues } from "./payment-dues";
import { useParts } from "./splits";
import { useDeferredDelete, usePendingDeletes } from "./use-deferred-delete";
import { useInsightsCalendar } from "./use-insights";
import { useValuation } from "./use-valuation";

function useCategoriesById(db: Database): ReadonlyMap<string, CategoryMeta> {
    const rows = useLiveQuery(categories, () =>
        db.select(getTableColumns(categories)).from(categories).where(isNull(categories.deletedAt))
    );
    return new Map(rows.map((row) => [row.id, row]));
}

export function useMeasureAnswer(
    db: Database,
    question: VoiceQuestion,
    subject: OriMeasureSubject,
    nowMs: number
): OriMeasureAnswer {
    const { language } = useLanguage();
    const calendar = useInsightsCalendar(db);
    const valuation = useValuation(db);
    const categoriesById = useCategoriesById(db);
    const parts = useParts(db, categoriesById);
    // Archived ones too: what they spent still counts.
    const accounts = useAccounts(db);
    const pending = usePendingDeletes();
    const now = new Date(nowMs);
    const { previous, start } = resolveOriWindow(question.period, now, calendar, language);
    const fromMs = (previous?.start ?? start).getTime();
    const rows = useLiveQuery(
        transactions,
        () =>
            db
                .select({
                    accountId: transactions.accountId,
                    amount: transactions.amount,
                    amountUsd: transactions.amountUsd,
                    categoryId: transactions.categoryId,
                    currency: transactions.currency,
                    date: transactions.date,
                    details: transactions.details,
                    exchangeRate: transactions.exchangeRate,
                    exchangeRateType: transactions.exchangeRateType,
                    id: transactions.id,
                    income: transactions.income,
                    note: transactions.note,
                })
                .from(transactions)
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        gte(transactions.date, new Date(fromMs)),
                        lte(transactions.date, new Date(nowMs)),
                        kept("transactions", pending)
                    )
                ),
        [fromMs, nowMs, pending],
        nowMs
    );
    return buildMeasureAnswer(subject, {
        accounts,
        calendar,
        categoriesById,
        language,
        now,
        parts,
        question,
        transactions: rows,
        valuation,
    });
}

export function useUpcomingAnswer(db: Database, question: VoiceQuestion, nowMs: number): OriUpcomingAnswer {
    const { language } = useLanguage();
    const calendar = useInsightsCalendar(db);
    const valuation = useValuation(db);
    const categoriesById = useCategoriesById(db);
    const accounts = useOpenAccounts(db);
    const { pendingId } = useDeferredDelete("row");
    const scheduled = useUpcomingTransactions(db, nowMs, false);
    const dues = usePaymentDues(db, nowMs);
    const placed = useLiveQuery(
        transactions,
        () =>
            db
                .select({ accountId: transactions.accountId, id: transactions.id })
                .from(transactions)
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        or(gt(transactions.recurringType, 0), gt(transactions.date, new Date(nowMs)))
                    )
                ),
        [nowMs],
        nowMs
    );
    return buildUpcomingAnswer({
        accountOf: new Map(placed.map(({ accountId, id }) => [id, accountId])),
        accounts,
        calendar,
        categoriesById,
        dues,
        language,
        now: new Date(nowMs),
        question,
        transactions: scheduled.rows.filter((row) => !goesWithPendingDelete(row, pendingId)),
        valuation,
    });
}

export interface OriBalance {
    currency: string;
    id: string;
    name: string;
    total: number;
}

export type OriBalanceAnswer =
    | { account: OriBalance; kind: "account" }
    | { accounts: readonly OriBalance[]; currency: string; kind: "all"; total: number }
    | { kind: "unknown"; name: string };

export function useBalanceAnswer(db: Database, accountName: string | null, nowMs: number): OriBalanceAnswer {
    const accounts = useOpenAccounts(db);
    const { displayCurrency } = useValuation(db);
    const { cells, overview, rates } = useOverviewOf(db, accounts, displayCurrency, nowMs);
    // Each account in its own currency, the way its own screen states it.
    const balances = accounts.map((account) => ({
        currency: account.currency,
        id: account.id,
        name: account.name,
        total: accountBalance(
            account,
            cells.filter((cell) => cell.accountId === account.id),
            rates
        ).total,
    }));
    if (accountName === null) {
        return { accounts: balances, currency: displayCurrency, kind: "all", total: overview?.total ?? 0 };
    }
    const account = findAccount(accountName, balances);
    return account === null ? { kind: "unknown", name: accountName } : { account, kind: "account" };
}

export interface OriBudget {
    amount: number;
    id: string;
    left: number;
    main: boolean;
    /** Null for the budget over everything, when it has no name of its own. */
    name: string | null;
    over: boolean;
    perDay: number;
    spent: number;
}

export interface OriBudgetAnswer {
    budgets: readonly OriBudget[];
    /** The category asked about, when nothing limits it. */
    categoryName: string | null;
    currency: string;
}

export function useBudgetAnswer(db: Database, categoryName: string | null, nowMs: number): OriBudgetAnswer {
    const { displayCurrency: currency } = useValuation(db);
    const contributions = useExpenseContributions(db, nowMs);
    const { pendingId } = useDeferredDelete("budget");
    const main = useMainBudget(db, nowMs, contributions);
    const perCategory = usePerCategoryBudgets(db, nowMs, contributions).filter(({ id }) => id !== pendingId);
    const categoriesById = useCategoriesById(db);
    const now = new Date(nowMs);
    const view = (budget: (typeof perCategory)[number] | NonNullable<typeof main>): OriBudget => ({
        amount: budget.amount,
        id: budget.id,
        left: budget.leftover,
        main: budget === main,
        name: budget === main ? budget.customName : budget.name,
        over: budget.overBudget,
        perDay: leftPerDay(budget.leftover, budget.window, now),
        spent: budget.spent,
    });
    if (categoryName !== null) {
        const category = findCategory(categoryName, categoriesById, "spent");
        // A subcategory with no limit of its own spends from its parent's.
        const budget =
            perCategory.find(({ categoryId }) => category !== null && categoryId === category.id) ??
            perCategory.find(({ categoryId }) => categoryId !== null && categoryId === category?.parentId);
        return { budgets: budget === undefined ? [] : [view(budget)], categoryName, currency };
    }
    const shown = main === null || main.id === pendingId ? perCategory : [main];
    return { budgets: shown.map(view), categoryName: null, currency };
}
