import { accountBalances } from "@/components/dashboard/home/model";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";

const accountsOf = new WeakMap<Ledger, ReturnType<typeof buildAccounts>>();

/** The open accounts with what each holds now, worked out once per ledger. */
export function paletteAccounts(ledger: Ledger) {
    const known = accountsOf.get(ledger);
    if (known) {
        return known;
    }
    const built = buildAccounts(ledger);
    accountsOf.set(ledger, built);
    return built;
}

function buildAccounts(ledger: Ledger) {
    const { accounts } = accountBalances(ledger, periodOf(ledger.today.slice(0, 7), ledger.firstDayOfMonth), true, []);
    const balances = new Map(accounts.map((row) => [row.id, row.balance]));
    return openAccounts(ledger.books).map((books) => ({
        balance: balances.get(books.localId) ?? 0,
        books,
        id: books.localId,
        name: books.name,
    }));
}
