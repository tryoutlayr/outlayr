import { accountBalance } from "@outlayr/money/account-balance";
import { installmentAllocations } from "@outlayr/money/installment-allocations";
import type { LoanPayment } from "@outlayr/money/loan";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, asc, gt, inArray, isNull, lte, or } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { Database } from "@/db/client";
import { installmentAllocations as allocationTable, installmentPlans, transactions, transfers } from "@/db/schema";
import type {
    RunwayDueInput,
    RunwayGoalInput,
    RunwayInput,
    RunwayLoanInput,
    RunwayTransactionInput,
} from "@/domain/runway";
import { projectRunway } from "@/domain/runway";
import { createCommand } from "@/state/atom-command";

import { useAccounts, useOverviewOf } from "./accounts";
import { useGlobalCurrency, useMeta } from "./app-meta";
import { Meta } from "./app-meta-core";
import type { PendingDeletes } from "./deletion-plan";
import { kept } from "./deletion-plan";
import { liveInstallmentAllocationsQuery, livePlansQuery } from "./installments-core";
import { useLedgerZone } from "./ledger-zone";
import { NO_READ, useLiveQuery } from "./live-query";
import { loanOwed, loanTermsOf } from "./loans-core";
import { usePaymentDues } from "./payment-dues";
import { useSavingsGoals } from "./savings-goals";
import { useDecoratedRows } from "./transactions";
import { LOG_COLUMNS } from "./transactions-core";
import { transactionsWithoutDues } from "./upcoming-merge";
import { useDeferredDelete, usePendingDeletes } from "./use-deferred-delete";

export type { GoalReserve, Runway, RunwayAccount, RunwayMonth, RunwayRow, RunwaySource } from "@/domain/runway";

function scheduledTransactionsQuery(db: Database, now: Date, pending: PendingDeletes) {
    return db
        .select({
            ...LOG_COLUMNS,
            accountId: transactions.accountId,
            updatedAt: transactions.updatedAt,
            onceRecurring: transactions.onceRecurring,
        })
        .from(transactions)
        .where(
            and(
                isNull(transactions.deletedAt),
                or(gt(transactions.recurringType, 0), gt(transactions.date, now)),
                kept("transactions", pending)
            )
        );
}

function futureTransfersQuery(db: Database, now: Date, pending: PendingDeletes) {
    return db
        .select({
            date: transfers.date,
            fromAccountId: transfers.fromAccountId,
            fromAmount: transfers.fromAmount,
            fromCurrency: transfers.fromCurrency,
            id: transfers.id,
            note: transfers.note,
            planId: transfers.installmentPlanId,
            toAccountId: transfers.toAccountId,
            toAmount: transfers.toAmount,
            toCurrency: transfers.toCurrency,
        })
        .from(transfers)
        .where(and(isNull(transfers.deletedAt), gt(transfers.date, now), kept("transfers", pending)))
        .orderBy(asc(transfers.date));
}

/** Settled only: a payment dated ahead would mark its installment paid before the money leaves. */
function loanPaymentsQuery(db: Database, loanIds: readonly string[], now: Date) {
    return db
        .select({
            amount: transfers.toAmount,
            date: transfers.date,
            fromAccountId: transfers.fromAccountId,
            id: transfers.id,
            loanId: transfers.toAccountId,
        })
        .from(transfers)
        .where(
            and(
                isNull(transfers.deletedAt),
                lte(transfers.date, now),
                inArray(transfers.toAccountId, [...loanIds]),
                isNull(transfers.installmentPlanId),
                isNull(transfers.splitForId)
            )
        )
        .orderBy(asc(transfers.date));
}

export function useRunwayLedger(db: Database, nowMs: number) {
    const zone = useLedgerZone(db);
    const displayCurrency = useGlobalCurrency(db);
    const overrides = useMeta(db, "runwayAccounts");
    const goalsOn = useMeta(db, "runwayGoals");
    const pending = usePendingDeletes();
    const pendingGoalId = useDeferredDelete("goal").pendingId;
    const all = useAccounts(db);
    const accounts = all.filter((account) => account.archivedAt === null && account.id !== pending.account);
    const { cells, overview, rates } = useOverviewOf(db, accounts, displayCurrency, nowMs);
    const zoneCalendar = zonedCalendar(zone);
    const now = new Date(nowMs);

    const scheduled = useLiveQuery(
        [transactions, transfers],
        () => scheduledTransactionsQuery(db, now, pending),
        [nowMs, pending],
        nowMs
    );
    const decorated = useDecoratedRows(db, scheduled);
    const dues = usePaymentDues(db, nowMs, { forecast: true });
    const accountIdOf = new Map(decorated.map((row) => [row.id, row.accountId]));
    const runwayTransactions: RunwayTransactionInput[] = transactionsWithoutDues(decorated, dues).map((row) => ({
        ...row,
        accountId: accountIdOf.get(row.id) ?? null,
        category: row.categoryName,
    }));

    const dueInputs: RunwayDueInput[] = dues.map((due) => {
        if (due.kind === "cuota") {
            return {
                accountId: due.accountId,
                amount: due.amount,
                billedIn: due.billedIn,
                count: due.count,
                currency: due.currency,
                dueOn: due.dueOn,
                index: due.index,
                kind: "cuota",
                name: due.name,
                overdue: due.overdue,
                planId: due.planId,
            };
        }
        if (due.kind === "card") {
            return {
                accountId: due.accountId,
                amount: due.amount,
                currency: due.currency,
                dueOn: due.dueOn,
                id: due.id,
                kind: "card",
                name: due.name,
            };
        }
        return {
            accountId: due.accountId,
            amount: due.amount,
            currency: due.currency,
            dueOn: due.dueOn,
            goalId: due.goalId,
            kind: "debt",
            name: due.name,
            person: due.person,
        };
    });

    const savings = useSavingsGoals(db, nowMs);
    const goalInputs: RunwayGoalInput[] = savings
        .filter((entry) => entry.goal.id !== pendingGoalId)
        .map((entry) => ({
            accountId: entry.goal.accountId,
            exact: entry.exact,
            id: entry.goal.id,
            name: entry.goal.name,
            saved: entry.saved,
            target: entry.target,
            targetDate: entry.goal.targetDate,
        }));

    const overviewById = new Map((overview?.rows ?? []).map((row) => [row.id, row]));
    const accountInputs = accounts.map((account) => {
        const row = overviewById.get(account.id);
        return {
            balance: row?.balance ?? 0,
            exact: row?.exact ?? true,
            id: account.id,
            interestRate: account.interestRate,
            kind: account.kind,
            maturityDate: account.maturityDate,
            name: account.name,
        };
    });

    const loanAccounts = accounts.filter((account) => account.loanTermMonths !== null);
    const loanIds = loanAccounts.map((account) => account.id);
    const loanKey = loanIds.join(",");
    const paymentRows = useLiveQuery(
        [transfers],
        () => (loanIds.length === 0 ? NO_READ : loanPaymentsQuery(db, loanIds, now)),
        [loanKey, nowMs],
        nowMs
    );
    const paymentsByLoan = new Map<string, LoanPayment[]>();
    for (const row of paymentRows) {
        if (row.loanId === row.fromAccountId || row.id === pending.row) {
            continue;
        }
        const bucket = paymentsByLoan.get(row.loanId);
        const payment = { amount: row.amount, date: row.date, id: row.id };
        if (bucket) {
            bucket.push(payment);
        } else {
            paymentsByLoan.set(row.loanId, [payment]);
        }
    }
    const loanInputs: RunwayLoanInput[] = loanAccounts.flatMap((account) => {
        const terms = loanTermsOf(account, zoneCalendar);
        const loanCells = cells.filter((cell) => cell.accountId === account.id);
        const balance = accountBalance(account, loanCells, rates);
        return [
            {
                accountId: account.id,
                currency: account.currency,
                name: account.name,
                owed: loanOwed(balance.total, account.currency),
                payments: paymentsByLoan.get(account.id) ?? [],
                terms,
                trackedSince: account.initialBalanceDate,
            },
        ];
    });

    const transferRows = useLiveQuery([transfers], () => futureTransfersQuery(db, now, pending), [nowMs, pending]);
    const plans = useLiveQuery(installmentPlans, () => livePlansQuery(db));
    const allocationRows = useLiveQuery(allocationTable, () => liveInstallmentAllocationsQuery(db));
    const { applied } = installmentAllocations(
        plans,
        transferRows.map(({ planId, ...row }) => ({ ...row, installmentPlanId: planId })),
        allocationRows
    );
    const transferInputs = transferRows.map(({ planId, ...row }) => ({
        ...row,
        plans:
            planId === null
                ? applied.filter((allocation) => allocation.transferId === row.id)
                : [{ amount: row.toAmount, planId }],
    }));

    const input: RunwayInput = {
        accounts: accountInputs,
        archivedNames: new Map(all.filter((account) => account.archivedAt !== null).map(({ id, name }) => [id, name])),
        currency: displayCurrency,
        dues: dueInputs,
        goals: goalInputs,
        goalsOn,
        loans: loanInputs,
        now,
        overrides,
        rates,
        transactions: runwayTransactions,
        transfers: transferInputs,
        zone,
    };
    return { runway: projectRunway(input), accounts, scheduled: decorated, dues, zone };
}

export function useRunway(db: Database, nowMs: number): ReturnType<typeof projectRunway> {
    return useRunwayLedger(db, nowMs).runway;
}

export const setRunwayAccount = createCommand({
    execute: Effect.fn("Runway.setAccount")(function* setAccount({
        db,
        accountId,
        included,
    }: {
        accountId: string;
        db: Database;
        included: boolean;
    }) {
        const current = yield* Meta.get(db, "runwayAccounts");
        yield* Meta.set(db, "runwayAccounts", { ...current, [accountId]: included });
    }),
    label: "runway:account",
});

export const setRunwayGoals = createCommand({
    execute: ({ db, enabled }: { db: Database; enabled: boolean }) => Meta.set(db, "runwayGoals", enabled),
    label: "runway:goals",
});
