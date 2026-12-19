import { toAccountKind } from "@outlayr/money/account-kind";
import { decimalsFor } from "@outlayr/money/currency";
import { loanStanding } from "@outlayr/money/loan";
import type { LoanPayment, LoanStanding, LoanTerms } from "@outlayr/money/loan";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone, ZonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, asc, eq, isNull, ne } from "drizzle-orm";

import type { Database } from "@/db/client";
import { installmentPlans, transactionSplits, transfers } from "@/db/schema";

import { useAccountBalanceDetails, useAccounts } from "./accounts";
import type { Account } from "./accounts-core";
import { useLedgerZone } from "./ledger-zone";
import { useLiveQuery } from "./live-query";
import type { Transaction } from "./transactions-core";
import { usePendingDeletes } from "./use-deferred-delete";

export interface LoanView {
    account: Account;
    calendar: ZonedCalendar;
    decimals: number;
    owed: number;
    payments: LoanPayment[];
    standing: LoanStanding;
    terms: LoanTerms;
    today: Date;
    zone: LedgerZone;
}

export function loanTermsOf(account: Account, calendar: ZonedCalendar): LoanTerms {
    const firstDue = account.loanFirstDue ?? account.initialBalanceDate;
    return {
        annualRate: account.interestRate ?? null,
        firstDue,
        payment: account.loanPayment ?? 0,
        paymentDay: account.paymentDay ?? calendar.parts(firstDue.getTime()).date,
        principal: account.loanPrincipal ?? 0,
        termMonths: account.loanTermMonths ?? 0,
    };
}

export function loanOwed(balanceTotal: number, currency: string): number {
    return roundMoney(Math.max(0, -balanceTotal), decimalsFor(currency));
}

/** A missing, deleted, archived or other-currency account is no paying account. */
export function loanPayerOf(loan: Account, accounts: readonly Account[]): Account | null {
    if (loan.loanFromAccountId === null) {
        return null;
    }
    const payer = accounts.find((account) => account.id === loan.loanFromAccountId);
    if (
        payer === undefined ||
        payer.archivedAt !== null ||
        payer.deletedAt !== null ||
        payer.currency !== loan.currency ||
        toAccountKind(payer.kind) !== "asset"
    ) {
        return null;
    }
    return payer;
}

export function sameCurrencyPayerAccounts(loan: Account, accounts: readonly Account[]): Account[] {
    return accounts.filter(
        (account) =>
            account.id !== loan.id &&
            account.archivedAt === null &&
            account.deletedAt === null &&
            account.currency === loan.currency &&
            toAccountKind(account.kind) === "asset"
    );
}

function liveLoanPaymentsQuery(db: Database, loanId: string) {
    return db
        .select({ amount: transfers.toAmount, date: transfers.date, id: transfers.id })
        .from(transfers)
        .where(
            and(
                isNull(transfers.deletedAt),
                eq(transfers.toAccountId, loanId),
                ne(transfers.fromAccountId, loanId),
                isNull(transfers.installmentPlanId),
                isNull(transfers.splitForId)
            )
        )
        .orderBy(asc(transfers.date));
}

export function useLoanStanding(db: Database, account: Account, owed: number, nowMs: number): LoanView | null {
    const zone = useLedgerZone(db);
    const pending = usePendingDeletes();
    const rows = useLiveQuery(transfers, () => liveLoanPaymentsQuery(db, account.id), [account.id]);
    const calendar = zonedCalendar(zone);
    if (account.loanTermMonths === null) {
        return null;
    }
    const decimals = decimalsFor(account.currency);
    const terms = loanTermsOf(account, calendar);
    const trackedDay = calendar.dayKey(account.initialBalanceDate.getTime());
    const payments = rows
        .filter((row) => row.id !== pending.row && calendar.dayKey(row.date.getTime()) >= trackedDay)
        .map((row) => ({ amount: row.amount, date: row.date, id: row.id }));
    const standing = loanStanding({
        calendar,
        decimals,
        owed,
        payments,
        terms,
        today: new Date(nowMs),
        trackedSince: account.initialBalanceDate,
    });
    return { account, calendar, decimals, owed, payments, standing, terms, today: new Date(nowMs), zone };
}

/** Reads the live owed balance and the loan's standing. Only call for a loan account. */
export function useLoanState(db: Database, account: Account, nowMs: number): LoanView | null {
    const details = useAccountBalanceDetails(db, account, nowMs);
    return useLoanStanding(db, account, loanOwed(details.balance.total, account.currency), nowMs);
}

function entrySplitsQuery(db: Database, transactionId: string | null) {
    return {
        all: () =>
            transactionId === null
                ? []
                : db
                      .select({ id: transactionSplits.id })
                      .from(transactionSplits)
                      .where(
                          and(eq(transactionSplits.transactionId, transactionId), isNull(transactionSplits.deletedAt))
                      )
                      .limit(1)
                      .all(),
    };
}

function entryPlansQuery(db: Database, transactionId: string | null) {
    return {
        all: () =>
            transactionId === null
                ? []
                : db
                      .select({ id: installmentPlans.id })
                      .from(installmentPlans)
                      .where(and(eq(installmentPlans.transactionId, transactionId), isNull(installmentPlans.deletedAt)))
                      .limit(1)
                      .all(),
    };
}

/** Same-currency live loans an expense row may be linked to, matching `linkExpenseToLoan`'s refusals. */
export function useLinkableLoans(db: Database, entry: Transaction | null): Account[] {
    const accounts = useAccounts(db);
    const transactionId = entry?.id ?? null;
    const splits = useLiveQuery(transactionSplits, () => entrySplitsQuery(db, transactionId), [transactionId]);
    const plans = useLiveQuery(installmentPlans, () => entryPlansQuery(db, transactionId), [transactionId]);
    if (
        entry === null ||
        entry.deletedAt !== null ||
        entry.income ||
        entry.feeForId !== null ||
        entry.transferId !== null ||
        entry.installmentId !== null ||
        entry.recurringType !== RECURRING_TYPE.none ||
        entry.onceRecurring ||
        entry.accountId === null ||
        entry.currency === null ||
        splits.length > 0 ||
        plans.length > 0
    ) {
        return [];
    }
    const from = accounts.find((account) => account.id === entry.accountId);
    if (from === undefined || from.currency !== entry.currency) {
        return [];
    }
    return accounts.filter(
        (account) =>
            account.loanTermMonths !== null &&
            account.deletedAt === null &&
            account.archivedAt === null &&
            account.currency === entry.currency &&
            account.id !== from.id
    );
}
