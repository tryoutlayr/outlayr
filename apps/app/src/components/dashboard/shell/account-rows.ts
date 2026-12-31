import { useContext, useDeferredValue } from "react";

import { catalogOf } from "@/components/dashboard/home/catalog";
import { accountBalances } from "@/components/dashboard/home/model";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { compactMoney } from "@/lib/ledger";
import { useDisplayFormat, useMetaValue } from "@/lib/ledger-settings";

import { DashboardContext } from "./dashboard";

// A longer figure crowds the name out, so it reads compact with the full one on hover.
const FULL_FIGURE_LIMIT = 13;
const HIDDEN = "•••";

const rowsOf = new WeakMap<Ledger, ReturnType<typeof buildRows>>();

// The dashboard value changes with every filter, and the compiler can't give these rows their own slot (the
// catalog lookups count as mutation), so they're kept per ledger: they show balances now, not the period.
function accountRows(ledger: Ledger) {
    const known = rowsOf.get(ledger);
    if (known) {
        return known;
    }
    const built = buildRows(ledger);
    rowsOf.set(ledger, built);
    return built;
}

function buildRows(ledger: Ledger) {
    const catalog = catalogOf(ledger);
    const { accounts } = accountBalances(ledger, periodOf(ledger.today.slice(0, 7), ledger.firstDayOfMonth), true, []);
    return accounts.flatMap(({ id, own }) => {
        const look = catalog.account(id);
        const account = ledger.accounts.get(id);
        return look && account ? [{ currency: account.currency, id, look, name: account.name, own }] : [];
    });
}

/** Every open account in its own order with its balance, or null while the ledger loads. */
export function useAccountRows() {
    const dashboard = useContext(DashboardContext);
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const hidden = useMetaValue("hideAmounts") === "true";
    // Balances recount on every write; the shell can show them a frame after the click.
    const ledger = useDeferredValue(dashboard?.ledger);
    if (!ledger) {
        return null;
    }
    return accountRows(ledger).map(({ currency, id, look, name, own }) => {
        const full = hidden ? HIDDEN : money(own, currency);
        const figure = full.length > FULL_FIGURE_LIMIT ? compactMoney(own, currency, numberLocale) : full;
        return { figure, id, look, name, title: figure === full ? name : `${name} · ${full}` };
    });
}
