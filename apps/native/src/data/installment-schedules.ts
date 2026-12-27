import { COUNTED_WHOLE, schedulesByPurchase } from "@outlayr/money/installments-by-month";
import type { SchedulesByPurchase } from "@outlayr/money/installments-by-month";
import { and, eq, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { Database } from "@/db/client";
import { accounts, installmentPlans, installments, transactions } from "@/db/schema";

import { useMeta } from "./app-meta";
import { Meta } from "./app-meta-core";
import type { SpendDb } from "./budget-spent";
import { kept, NO_PENDING_DELETES } from "./deletion-plan";
import type { PendingDeletes } from "./deletion-plan";
import { NO_READ, useLiveQuery } from "./live-query";
import { usePendingDeletes } from "./use-deferred-delete";

const plannedPurchasesQuery = (db: SpendDb, pending: PendingDeletes) =>
    db
        .select({
            amount: transactions.amount,
            amountUsd: transactions.amountUsd,
            currency: transactions.currency,
            date: transactions.date,
            id: transactions.id,
            planCurrency: accounts.currency,
            planId: installmentPlans.id,
        })
        .from(installmentPlans)
        .innerJoin(accounts, eq(accounts.id, installmentPlans.accountId))
        .innerJoin(transactions, eq(transactions.id, installmentPlans.transactionId))
        .where(
            and(
                isNull(installmentPlans.deletedAt),
                isNull(transactions.deletedAt),
                eq(transactions.income, false),
                kept("installmentPlans", pending),
                kept("transactions", pending)
            )
        );

const dueInstallmentsQuery = (db: SpendDb) =>
    db
        .select({
            amount: installments.amount,
            dueDate: installments.dueDate,
            planId: installments.planId,
            sequence: installments.sequence,
        })
        .from(installments)
        .where(isNull(installments.deletedAt));

const schedulesFrom = (
    purchases: Awaited<ReturnType<typeof plannedPurchasesQuery>>,
    due: Awaited<ReturnType<typeof dueInstallmentsQuery>>
) =>
    schedulesByPurchase(
        purchases.map(({ id, planCurrency, planId }) => ({ currency: planCurrency, id: planId, transactionId: id })),
        due,
        purchases
    );

/** The installments each purchase counts by in budgets and insights; none while the person keeps purchases whole. */
export function useSchedules(db: Database): SchedulesByPurchase {
    const byMonth = useMeta(db, "installmentsByMonth");
    const pending = usePendingDeletes();
    const purchases = useLiveQuery(
        [installmentPlans, accounts, transactions],
        () => (byMonth ? plannedPurchasesQuery(db, pending) : NO_READ),
        [byMonth, pending]
    );
    const due = useLiveQuery(installments, () => (byMonth ? dueInstallmentsQuery(db) : NO_READ), [byMonth]);
    return purchases.length === 0 ? COUNTED_WHOLE : schedulesFrom(purchases, due);
}

/** {@link useSchedules} for reads outside React. */
export const loadSchedules = Effect.fn("InstallmentSchedules.load")(function* loadSchedules(db: SpendDb) {
    if (!(yield* Meta.get(db, "installmentsByMonth"))) {
        return COUNTED_WHOLE;
    }
    const [purchases, due] = yield* Effect.tryPromise(() =>
        Promise.all([plannedPurchasesQuery(db, NO_PENDING_DELETES), dueInstallmentsQuery(db)])
    );
    return schedulesFrom(purchases, due);
});
