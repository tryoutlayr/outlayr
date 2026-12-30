import { accountBalance } from "@outlayr/money/account-balance";
import { toAccountKind } from "@outlayr/money/account-kind";
import { isPayoffPlan } from "@outlayr/money/savings-goal";
import type { RateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { Database } from "@/db/client";
import { savingsGoals } from "@/db/schema";

import { useOpenAccounts, useOverviewOf } from "./accounts";
import type { SettledCell } from "./accounts";
import type { Account } from "./accounts-core";
import { useGlobalCurrency } from "./app-meta";
import { cardStatements } from "./card-statement";
import type { CardDueInput, DuePayment, PayoffDueInput } from "./due-payments";
import { duePayments, listedPayments } from "./due-payments";
import { useInstallmentPlans } from "./installments";
import type { PlanWithStanding } from "./installments-core";
import { useLedgerZone } from "./ledger-zone";
import { useLiveQuery } from "./live-query";
import { payoffEndedOn } from "./payoff-plans";
import { savingsGoalsQuery } from "./savings-goals-core";
import type { SavingsGoal } from "./savings-goals-core";
import { useDeferredDelete } from "./use-deferred-delete";

export interface PaymentDuesInput {
    accounts: readonly Account[];
    cells: readonly SettledCell[];
    goals: readonly SavingsGoal[];
    nowMs: number;
    plans: readonly PlanWithStanding[];
    rates: RateTable;
}

function cellsByAccount(cells: readonly SettledCell[]): Map<string, SettledCell[]> {
    const byAccount = new Map<string, SettledCell[]>();
    for (const cell of cells) {
        if (cell.accountId === null) {
            continue;
        }
        const bucket = byAccount.get(cell.accountId);
        if (bucket) {
            bucket.push(cell);
        } else {
            byAccount.set(cell.accountId, [cell]);
        }
    }
    return byAccount;
}

function cardsIn(
    accounts: readonly Account[],
    byAccount: ReadonlyMap<string, SettledCell[]>,
    plans: readonly PlanWithStanding[],
    rates: RateTable,
    nowMs: number,
    zone: LedgerZone
): CardDueInput[] {
    return accounts.flatMap((account) => {
        if (
            toAccountKind(account.kind) !== "liability" ||
            account.paymentDay === null ||
            account.statementDay === null
        ) {
            return [];
        }
        const own = byAccount.get(account.id) ?? [];
        const ownPlans = plans.filter(({ plan }) => plan.accountId === account.id);
        return cardStatements(account, own, rates, ownPlans, nowMs, zone).map((statement) => ({ account, statement }));
    });
}

function payoffsIn(
    accounts: readonly Account[],
    byAccount: ReadonlyMap<string, SettledCell[]>,
    goals: readonly SavingsGoal[],
    rates: RateTable,
    zone: LedgerZone
): PayoffDueInput[] {
    return accounts.flatMap((account) => {
        const kind = toAccountKind(account.kind);
        if (kind !== "person" && kind !== "liability") {
            return [];
        }
        const own = goals.filter((goal) => goal.accountId === account.id);
        if (own.length === 0) {
            return [];
        }
        const cells = byAccount.get(account.id) ?? [];
        const live = own.find((goal) => payoffEndedOn(goal, account, cells, rates, zone) === null);
        if (live === undefined) {
            return [];
        }
        const balance = accountBalance(account, cells, rates);
        if (!balance.exact || !(balance.total < 0)) {
            return [];
        }
        return [{ account, goalId: live.id, owed: -balance.total, targetDate: live.targetDate }];
    });
}

export interface PaymentDuesOptions {
    /**
     * For a balance projection: only money that has already moved counts as paid, a missed card payment stays listed,
     * and a cuota inside a card's statement is marked instead of dropped.
     */
    forecast?: boolean;
    /** How many months of cuotas to list, this one included; past them each plan keeps only its next. */
    months?: number;
    /** Lists every cuota before this day, when that is further ahead than the Upcoming list goes. */
    until?: Date | null;
}

/** Every due a card, a cuota or a payoff plan puts ahead of today, as a list would show it. */
export function paymentDues(
    { accounts, cells, goals, nowMs, plans, rates }: PaymentDuesInput,
    zone = DEVICE_ZONE,
    { forecast = false, months, until = null }: PaymentDuesOptions = {}
): DuePayment[] {
    const open = new Set(accounts.map((account) => account.id));
    const openPlans = plans.filter(({ plan }) => open.has(plan.accountId));
    const byAccount = cellsByAccount(cells);
    const now = new Date(nowMs);
    return listedPayments(
        duePayments(
            {
                cards: cardsIn(accounts, byAccount, openPlans, rates, nowMs, zone),
                now,
                payoffs: payoffsIn(accounts, byAccount, goals, rates, zone),
                plans: openPlans,
            },
            zone,
            forecast
        ),
        now,
        zone,
        forecast,
        months,
        until
    );
}

export function usePaymentDues(db: Database, nowMs: number, options: PaymentDuesOptions = {}): DuePayment[] {
    const zone = useLedgerZone(db);
    const all = useOpenAccounts(db);
    const { pendingId } = useDeferredDelete("account");
    const accounts = pendingId === null ? all : all.filter((account) => account.id !== pendingId);
    const displayCurrency = useGlobalCurrency(db);
    const { cells, rates } = useOverviewOf(db, accounts, displayCurrency, nowMs);
    const plans = useInstallmentPlans(db, nowMs, undefined, options.forecast);
    const goals = useLiveQuery(savingsGoals, () => savingsGoalsQuery(db));
    const { pendingId: pendingGoalId } = useDeferredDelete("goal");
    const liveGoals = goals.filter((goal) => goal.id !== pendingGoalId && isPayoffPlan(goal));
    return paymentDues({ accounts, cells, goals: liveGoals, nowMs, plans, rates }, zone, options);
}
