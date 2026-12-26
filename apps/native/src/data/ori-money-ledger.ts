import { accountBalance } from "@outlayr/money/account-balance";
import { isPerson } from "@outlayr/money/account-kind";
import { decimalsFor } from "@outlayr/money/currency";
import { loanStanding } from "@outlayr/money/loan";
import { roundMoney } from "@outlayr/money/round";
import { isPayoffPlan } from "@outlayr/money/savings-goal";
import { buildRateTable } from "@outlayr/money/valuation";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { and, isNotNull, isNull } from "drizzle-orm";

import type { Database } from "@/db/client";
import { accounts, budgets, mainBudget, savingsGoals } from "@/db/schema";
import type { OriMoneyLedger, OriOwed, SavedOriBudget } from "@/domain/ori-money";

import type { Account } from "./accounts-core";
import { Meta } from "./app-meta-core";
import { settledAccountCellQuery, toCurrencyCells } from "./cell-query";
import { readPlans } from "./installments-core";
import { resolveLedgerZone } from "./ledger-zone";
import { liveLoanPayments, loanTermsOf } from "./loans-core";
import {
    settledOutsideMoveQuery,
    settledOutsidePaymentQuery,
    settledTransferInboundQuery,
    settledTransferOutboundQuery,
    toTransferCell,
} from "./transfer-cells";

function balanceIn(db: Database, account: Account, now: Date, zone: LedgerZone) {
    const settled = [db, account.id, now, undefined, zone] as const;
    const outbound = settledTransferOutboundQuery(...settled).all();
    const inbound = [
        ...settledTransferInboundQuery(...settled).all(),
        ...settledOutsidePaymentQuery(...settled).all(),
        ...settledOutsideMoveQuery(...settled).all(),
    ];
    return accountBalance(
        account,
        [
            ...toCurrencyCells(settledAccountCellQuery(...settled).all()),
            ...outbound.map((row) => toTransferCell(row, false)),
            ...inbound.map((row) => toTransferCell(row, true)),
        ],
        // Rates are read apart. Only an entry in another currency needs one, and then `exact` says it is missing.
        buildRateTable([])
    );
}

/** Null once it is paid off. */
function loanOwed(db: Database, loan: Account, now: Date, zone: LedgerZone): OriOwed | null {
    const balance = balanceIn(db, loan, now, zone);
    const calendar = zonedCalendar(zone);
    const decimals = decimalsFor(loan.currency);
    const owed = roundMoney(Math.max(0, -balance.total), decimals);
    const terms = loanTermsOf(loan, calendar);
    const { next } = loanStanding({
        calendar,
        decimals,
        owed,
        payments: liveLoanPayments(db, loan.id).all(),
        terms,
        today: now,
        trackedSince: loan.initialBalanceDate,
    });
    return next === null
        ? null
        : {
              accountId: loan.id,
              count: Math.max(terms.termMonths, next.number),
              currency: loan.currency,
              due: next.due,
              exact: balance.exact,
              fromAccountId: loan.loanFromAccountId,
              id: loan.id,
              kind: "loan",
              least: next.interest,
              left: roundMoney(owed + next.interest, decimals),
              name: loan.name,
              next: next.amount,
              nth: next.number,
          };
}

function ordersOwed(db: Database, open: readonly Account[], now: Date, zone: LedgerZone): OriOwed[] {
    return readPlans(db, now, undefined, zone).flatMap(({ plan, purchase, standing }): OriOwed[] => {
        const account = open.find(({ id }) => id === plan.accountId);
        const { next } = standing;
        return account === undefined || next === null
            ? []
            : [
                  {
                      accountId: account.id,
                      count: standing.installmentsTotal,
                      currency: plan.currency,
                      due: next.row.dueDate,
                      exact: true,
                      fromAccountId: null,
                      id: plan.id,
                      kind: "order",
                      least: 0,
                      left: standing.remaining,
                      name: purchase?.note.trim() || account.name,
                      next: next.remaining,
                      nth: next.row.sequence,
                  },
              ];
    });
}

export function readOriMoney(
    db: Database,
    now: Date
): Pick<OriMoneyLedger, "accounts" | "budgets" | "currency" | "goals" | "owed"> {
    const currency = Meta.getSync(db, "currency");
    const zone = resolveLedgerZone(Meta.getSync(db, "homeTimeZone"), Meta.getSync(db, "timeZone"));
    const rows = db.select().from(accounts).where(isNull(accounts.deletedAt)).all();
    const open = rows.filter(({ archivedAt }) => archivedAt === null);
    const limits = db
        .select({
            amount: budgets.amount,
            categoryId: budgets.categoryId,
            currency: budgets.currency,
            id: budgets.id,
            type: budgets.type,
        })
        .from(budgets)
        .where(and(isNull(budgets.deletedAt), isNotNull(budgets.categoryId)))
        .all();
    const overall = db
        .select({
            amount: mainBudget.amount,
            currency: mainBudget.currency,
            id: mainBudget.id,
            type: mainBudget.type,
        })
        .from(mainBudget)
        .where(isNull(mainBudget.deletedAt))
        .limit(1)
        .all();
    return {
        accounts: rows.map((account) => {
            const { archivedAt, currency: held, id, kind, name } = account;
            const balance = isPerson(account) ? balanceIn(db, account, now, zone) : null;
            const owes = balance?.exact ? roundMoney(balance.total, decimalsFor(held)) : null;
            return { archivedAt, currency: held, id, kind, name, owes };
        }),
        budgets: [...overall.map((row) => ({ ...row, categoryId: null })), ...limits].map((row): SavedOriBudget => ({
            ...row,
            currency: row.currency ?? currency,
        })),
        currency,
        goals: db
            .select({
                accountId: savingsGoals.accountId,
                amount: savingsGoals.targetAmount,
                currency: savingsGoals.currency,
                date: savingsGoals.targetDate,
                id: savingsGoals.id,
                name: savingsGoals.name,
            })
            .from(savingsGoals)
            .where(isNull(savingsGoals.deletedAt))
            .all()
            .filter((goal) => !isPayoffPlan({ targetAmount: goal.amount })),
        owed: [
            ...open.flatMap((account) =>
                account.loanTermMonths === null ? [] : (loanOwed(db, account, now, zone) ?? [])
            ),
            ...ordersOwed(db, open, now, zone),
        ].sort((a, b) => a.due.getTime() - b.due.getTime()),
    };
}
