import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useContext, useDeferredValue } from "react";
import { useIntlayer } from "react-intlayer";

import { useOpenFlow } from "@/components/dashboard/accounts/flows";
import { catalogOf } from "@/components/dashboard/home/catalog";
import { accountBalances } from "@/components/dashboard/home/model";
import { AccountTile } from "@/components/ledger/tiles";
import {
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from "@/components/ui/sidebar";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { compactMoney } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { DashboardContext } from "./dashboard";

const ROWS = 3;

// A longer figure crowds the name out of the rail, so it reads compact with the full one on hover.
const FULL_FIGURE_LIMIT = 13;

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
    const { accounts } = accountBalances(ledger, periodOf(ledger.today.slice(0, 7), ledger.firstDayOfMonth), true, []);
    const rows = accounts.flatMap(({ id, own }) => {
        const look = catalog.account(id);
        const account = ledger.accounts.get(id);
        return look && account ? [{ currency: account.currency, id, look, name: account.name, own }] : [];
    });
    return { hidden: rows.length - ROWS, shown: rows.slice(0, ROWS) };
}

export function SidebarAccounts() {
    const dashboard = useContext(DashboardContext);
    const copy = useIntlayer("dashboard-shell").sidebarAccounts;
    const add = useIntlayer("dashboard-accounts").actions.addAccount;
    const openFlow = useOpenFlow();
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const { isMobile, setOpenMobile, state } = useSidebar();
    const close = () => setOpenMobile(false);
    // Balances recount on every write; the rail can show them a frame after the click.
    const ledger = useDeferredValue(dashboard?.ledger);
    if (!ledger || (state === "collapsed" && !isMobile)) {
        return null;
    }
    const { hidden, shown } = sidebarRows(ledger);
    const figure = (amount: number, currency: string) => {
        const full = money(amount, currency);
        const short = full.length > FULL_FIGURE_LIMIT ? compactMoney(amount, currency, numberLocale) : full;
        return { full, short };
    };
    return (
        <SidebarGroup className="px-4 pt-3 pb-3">
            <SidebarGroupLabel
                className="hover:text-sidebar-foreground h-8 gap-1 px-2 transition-colors"
                render={
                    <Link
                        activeOptions={{ exact: true }}
                        onClick={close}
                        to="/accounts"
                        viewTransition={viewTransition("push-left")}
                    />
                }
            >
                {copy.label}
            </SidebarGroupLabel>
            <SidebarGroupAction
                aria-label={add.value}
                className="app-add top-4 right-3"
                onClick={() => {
                    close();
                    openFlow({ kind: "create", type: "bank" });
                }}
                type="button"
            >
                <HugeiconsIcon icon={PlusSignIcon} size={15} strokeWidth={1.75} />
            </SidebarGroupAction>
            <SidebarGroupContent>
                {shown.length === 0 ? (
                    <p className="text-sidebar-foreground/55 text-app-caption px-2 pt-1 pb-1.5">{copy.empty}</p>
                ) : (
                    <SidebarMenu className="app-accounts-in mt-1 gap-0">
                        {shown.map((account) => {
                            const { full, short } = figure(account.own, account.currency);
                            return (
                                <SidebarMenuItem key={account.id}>
                                    <SidebarMenuButton
                                        className="h-8 gap-2 px-2"
                                        title={short === full ? account.name : `${account.name} · ${full}`}
                                        onClick={close}
                                        render={
                                            <Link
                                                params={{ accountId: account.id }}
                                                to="/accounts/$accountId"
                                                viewTransition={viewTransition("push-left")}
                                            />
                                        }
                                    >
                                        <AccountTile account={account.look} size="sm" />
                                        <span className="text-sidebar-foreground text-app-body min-w-0 flex-1 truncate font-normal">
                                            {account.name}
                                        </span>
                                        <span className="dash-figure text-sidebar-foreground/75 text-app-caption ms-auto shrink-0 text-right whitespace-nowrap">
                                            {short}
                                        </span>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            );
                        })}
                        {hidden > 0 ? (
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    className="text-sidebar-foreground/55 hover:text-sidebar-foreground text-app-caption h-7 px-2"
                                    onClick={close}
                                    render={<Link to="/accounts" viewTransition={viewTransition("push-left")} />}
                                >
                                    <span>{copy.more({ count: String(hidden) })}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ) : null}
                    </SidebarMenu>
                )}
            </SidebarGroupContent>
        </SidebarGroup>
    );
}
