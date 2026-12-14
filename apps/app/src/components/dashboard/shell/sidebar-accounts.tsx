import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import { useIntlayer } from "react-intlayer";

import { useOpenFlow } from "@/components/dashboard/accounts/flows";
import { catalogOf } from "@/components/dashboard/home/catalog";
import { accountBalances } from "@/components/dashboard/home/model";
import { AccountTile } from "@/components/ledger/tiles";
import { useSidebar } from "@/components/ui/sidebar";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { DashboardContext } from "./dashboard";

const ROWS = 3;
const ROW =
    "hover:bg-app-hover rounded-app-sm flex min-h-8.75 flex-wrap items-center gap-x-2 gap-y-0.5 px-1.5 py-1 transition-colors duration-150";

const sidebarRowsOf = new WeakMap<Ledger, ReturnType<typeof buildSidebarRows>>();

// The dashboard value changes with every filter, and the compiler can't give these rows their own slot (the
// catalog lookups count as mutation), so they're kept per ledger: the sidebar shows balances now, not the period.
function sidebarRows(ledger: Ledger) {
    const known = sidebarRowsOf.get(ledger);
    if (known) {
        return known;
    }
    const built = buildSidebarRows(ledger);
    sidebarRowsOf.set(ledger, built);
    return built;
}

function buildSidebarRows(ledger: Ledger) {
    const catalog = catalogOf(ledger);
    const { accounts, net } = accountBalances(
        ledger,
        periodOf(ledger.today.slice(0, 7), ledger.firstDayOfMonth),
        true,
        []
    );
    const shown = accounts
        .flatMap(({ balance, id }) => {
            const look = catalog.account(id);
            const name = ledger.accounts.get(id)?.name;
            return look && name !== undefined ? [{ balance, id, look, name }] : [];
        })
        .slice(0, ROWS);
    return { net, shown };
}

export function SidebarAccounts() {
    const dashboard = useContext(DashboardContext);
    const copy = useIntlayer("dashboard-shell").sidebarAccounts;
    const add = useIntlayer("dashboard-accounts").actions.addAccount;
    const openFlow = useOpenFlow();
    const { money } = useDisplayFormat();
    const { setMobileOpen } = useSidebar();
    // Plain links skip Sidebar.Item, which is what closes the mobile drawer on navigation.
    const close = () => setMobileOpen(false);
    const ledger = dashboard?.ledger;
    if (!ledger) {
        return null;
    }
    const { net, shown } = sidebarRows(ledger);
    return (
        <div className="border-app-rule mt-auto mb-0.5 shrink-0 border-t pt-2.5">
            <div className="flex h-8 items-center px-3">
                <Link
                    activeOptions={{ exact: true }}
                    className="text-muted-foreground hover:text-app-ink text-app-caption font-medium transition-colors duration-150"
                    onClick={close}
                    to="/accounts"
                    viewTransition={viewTransition("push-left")}
                >
                    {copy.label}
                </Link>
                <button
                    aria-label={add.value}
                    className="app-add text-muted-foreground hover:text-app-ink hover:bg-app-hover focus-visible:ring-ring rounded-app-sm ms-auto inline-flex size-6 items-center justify-center outline-none focus-visible:ring-2"
                    onClick={() => {
                        close();
                        openFlow({ kind: "create", type: "bank" });
                    }}
                    type="button"
                >
                    <HugeiconsIcon icon={PlusSignIcon} size={15} strokeWidth={1.75} />
                </button>
            </div>
            <div className="mt-0.5 px-2.5">
                {shown.length === 0 ? (
                    <p className="text-muted-foreground text-app-caption px-0.5 pt-1 pb-1.5">{copy.empty}</p>
                ) : (
                    <ul className="app-accounts-in flex flex-col">
                        {shown.map((account) => (
                            <li key={account.id}>
                                <Link
                                    className={ROW}
                                    onClick={close}
                                    params={{ accountId: account.id }}
                                    to="/accounts/$accountId"
                                    viewTransition={viewTransition("push-left")}
                                >
                                    <span className="flex min-w-20 flex-1 items-center gap-2">
                                        <AccountTile account={account.look} size="sm" />
                                        <span className="text-app-label min-w-0 flex-1 wrap-anywhere whitespace-normal">
                                            {account.name}
                                        </span>
                                    </span>
                                    <span className="dash-figure text-app-caption ms-auto max-w-full shrink-0 text-right wrap-anywhere whitespace-normal">
                                        {money(account.balance, ledger.currency)}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="border-app-rule mt-1.5 flex min-h-10.5 flex-wrap items-center gap-x-2 gap-y-0.5 border-t px-px py-1">
                    <span className="text-app-label min-w-0">{copy.netWorth}</span>
                    <span className="dash-figure text-app-label ms-auto max-w-full shrink-0 text-right font-medium wrap-anywhere whitespace-normal">
                        {money(net, ledger.currency)}
                    </span>
                </div>
            </div>
        </div>
    );
}
