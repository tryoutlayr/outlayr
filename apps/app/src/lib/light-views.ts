import type { PushRow } from "@outlayr/backend/confect/sync";
import { settingsOf } from "@outlayr/money/ledger-view";

import { accountsCovered } from "@/components/dashboard/accounts/model";
import { LOOKBACK } from "@/components/dashboard/budgets/model";
import { homeCovered } from "@/components/dashboard/home/model";
import { listCovered, rangeOf } from "@/components/dashboard/transactions/model";
import { pageQueryOf } from "@/components/dashboard/transactions/search";
import type { PageSearch } from "@/components/dashboard/transactions/search";

import { standingAt } from "./dashboard-series";
import { prepareLedger, startOfDay } from "./dashboard-series-ledger";
import type { Ledger } from "./dashboard-series-ledger";
import { periodKeyOf, periodOf, shiftPeriodKey } from "./dashboard-series-period";
import type { Period } from "./dashboard-series-period";
import type { LightPath } from "./ledger-window";

/**
 * Whether the rows hold every purchase whose installments count in what they cover. No date is compared with now, so
 * an answer stays true while its rows do. A summed month cannot be cut, so any schedule that touches one refuses it.
 */
function installmentsCovered({ books, opening }: Pick<Ledger, "books" | "opening">) {
    if (opening === null || !settingsOf(books.appMeta).installmentsByMonth) {
        return true;
    }
    const { cutoff, history } = opening;
    const boughtAt = new Map(books.transactions.map((row) => [row.localId, row.date]));
    return books.installmentPlans.every((plan) => {
        const due = books.installments.filter(
            (row) => row.deletedAt === null && row.planId === plan.localId && row.sequence > 0
        );
        if (plan.deletedAt !== null || due.length === 0) {
            return true;
        }
        const at = boughtAt.get(plan.transactionId);
        return history
            ? at !== undefined && at >= cutoff && due.every((row) => row.dueDate >= cutoff)
            : at !== undefined || due.every((row) => row.dueDate < cutoff);
    });
}

export function viewCovered(ledger: Ledger, period: Period, pathname: string, search: PageSearch & { tab?: string }) {
    if (ledger.opening === null) {
        return true;
    }
    // The historical totals have no category breakdown or individual rows for drilldowns.
    if (ledger.opening.history && pathname !== "/transactions" && (pathname !== "/" || Object.keys(search).length)) {
        return false;
    }
    // Home and Budgets total spending by installment. Accounts and Transactions show entries whole.
    if ((pathname === "/" || pathname === "/budgets") && !installmentsCovered(ledger)) {
        return false;
    }
    switch (pathname) {
        case "/": {
            return homeCovered(ledger, period);
        }
        case "/accounts": {
            return accountsCovered(ledger);
        }
        case "/budgets": {
            // Details and edits can read arbitrarily old windows. Only the unfiltered overview has a fixed lookback,
            // and its tabs are three lists of that same overview.
            if (Object.keys(search).some((key) => key !== "tab") || !homeCovered(ledger, period)) {
                return false;
            }
            const first = periodOf(shiftPeriodKey(period.key, -LOOKBACK), ledger.firstDayOfMonth);
            const main = ledger.books.mainBudget.find((row) => row.deletedAt === null);
            return (
                ledger.rows.some((row) => row.day <= first.from) &&
                (!main ||
                    (!main.rollover &&
                        startOfDay(ledger, standingAt(ledger, main, null, ledger.now).from) >= ledger.opening.cutoff))
            );
        }
        case "/transactions": {
            const { custom, span } = pageQueryOf(search);
            return listCovered(ledger, rangeOf({ custom, key: period.key, span }, ledger.firstDayOfMonth));
        }
        default: {
            return false;
        }
    }
}

export function reachesOpening({ books, opening }: Pick<Ledger, "books" | "opening">, rows: readonly PushRow[]) {
    if (opening === null) {
        return false;
    }
    return rows.some((row) => {
        switch (row.table) {
            case "outsideMoves":
            case "outsidePayments":
            case "transactions":
            case "transfers": {
                const held = books[row.table].find((doc) => doc.localId === row.localId);
                return row.fields.date < opening.cutoff || (held !== undefined && held.date < opening.cutoff);
            }
            default: {
                return false;
            }
        }
    });
}

export function coveredLedger(path: LightPath, books: Ledger["books"], now: number, opening: Ledger["opening"]) {
    const ledger = prepareLedger(books, now, opening);
    const period = periodOf(periodKeyOf(ledger.today, ledger.firstDayOfMonth), ledger.firstDayOfMonth);
    return viewCovered(ledger, period, path, {}) ? ledger : null;
}
