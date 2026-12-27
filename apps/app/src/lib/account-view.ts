import { ledgerGlance } from "@outlayr/money/ledger-view";
import { utcDayStart } from "@outlayr/money/ledger-zone";
import type { DbClient } from "@tanstack/react-db";

import { accountsWorth } from "@/components/dashboard/accounts/model";

import type { Ledger } from "./dashboard-series-ledger";
import type { PulledRow, Seeded } from "./ledger-sync";

export const RECENT_DAYS = 30;

interface Figures {
    asOf: number;
    ledger: Ledger;
    overview: ReturnType<typeof ledgerGlance>;
    rates: string;
    worth: ReturnType<typeof accountsWorth>;
}

export interface AccountView {
    cursor: number;
    figures?: Figures;
    recent?: { opening: NonNullable<Ledger["opening"]>; seeded: Seeded };
    rows: readonly PulledRow[];
}

export const accountViews = new WeakMap<DbClient, AccountView>();

/** The glance knows entries only, and an installment counted by month starts to count when it falls due. */
export function overviewOf(ledger: Ledger) {
    const overview = ledgerGlance(ledger.books, ledger.now, ledger.opening);
    return { ...overview, nextChangeAt: Math.min(overview.nextChangeAt, ledger.nextInstallmentAt) };
}

export function currentFigures(view: AccountView, books: Ledger["books"], now: number) {
    const saved = view.figures;
    // Rates have their own clock. UTC midnight can reprice an account before its local day ends.
    return saved &&
        saved.asOf <= now &&
        now < saved.overview.nextChangeAt &&
        utcDayStart(saved.asOf) === utcDayStart(now) &&
        saved.rates === JSON.stringify(books.exchangeRates)
        ? saved
        : undefined;
}

export function accountFigures(view: AccountView, ledger: Ledger) {
    const { books, now } = ledger;
    const saved = currentFigures(view, books, now);
    if (saved) {
        return saved;
    }
    let worth: Figures["worth"] | undefined;
    const figures = {
        asOf: now,
        ledger,
        overview: overviewOf(ledger),
        rates: JSON.stringify(books.exchangeRates),
        get worth() {
            return (worth ??= accountsWorth(ledger, RECENT_DAYS));
        },
    };
    view.figures = figures;
    return figures;
}

// A changed row moves to the end of the seq walk. Tombstones still reach the normal table seeders.
export function advanceAccounts(view: AccountView, delta: readonly PulledRow[]): AccountView {
    const changed = new Set(delta.map((row) => `${row.table}/${row.localId}`));
    return {
        cursor: delta.at(-1)?.seq ?? view.cursor,
        rows: [...view.rows.filter((row) => !changed.has(`${row.table}/${row.localId}`)), ...delta],
    };
}
