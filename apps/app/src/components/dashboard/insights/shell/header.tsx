import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { accountBalances } from "@/components/dashboard/home/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { toggledAccounts } from "@/components/dashboard/shell/filters";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { highlightList } from "@/components/ui/popup-motion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { selectionRef } from "@/lib/selection";
import { cn } from "@/lib/utils";

import { useInsightsLayout } from "../use-wide";
import { CONTROL } from "./control";
import { PeriodNavigation, YearNavigation } from "./period";
import { SECTIONS, sectionOf } from "./sections";
import type { SectionId } from "./sections";

function AddEntryButton() {
    const { add } = useIntlayer("dashboard");
    const { open } = useAccountFlows();
    return (
        <Button className="whitespace-nowrap" onClick={() => open({ kind: "entry" })} type="button" variant="default">
            <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />
            {add.entry}
        </Button>
    );
}

const ACCOUNT_ROW =
    "hover:bg-app-hover rounded-app-sm text-app-label flex h-auto min-h-8.5 w-full shrink-0 justify-start gap-2 px-2 py-1.5 text-start font-normal wrap-anywhere whitespace-normal";

function AccountSelect() {
    const { filters, ledger, setFilters } = useDashboard();
    const { money } = useDisplayFormat();
    const { filters: home } = useIntlayer("dashboard-home");
    const shell = useIntlayer("dashboard-insights-shell");
    const { filters: base } = useIntlayer("dashboard");
    const [query, setQuery] = useState("");
    const accounts = openAccounts(ledger.books);
    if (accounts.length < 2) {
        return null;
    }
    const balances = new Map(
        accountBalances(ledger, filters.range, false, []).accounts.map((each) => [each.id, each.balance])
    );
    const needle = query.trim().toLocaleLowerCase();
    const matches = (name: string) => name.toLocaleLowerCase().includes(needle);
    let label: ReactNode = shell.allAccounts;
    if (filters.accounts.length === 1) {
        const only = ledger.accounts.get(filters.accounts[0] ?? "")?.name;
        label = only || home.accountsCount({ count: 1 });
    } else if (filters.accounts.length > 0) {
        label = home.accountsCount({ count: filters.accounts.length });
    }
    return (
        <Popover onOpenChange={(open) => (open ? undefined : setQuery(""))}>
            <PopoverTrigger className={cn(CONTROL, "text-app-ink font-medium")} type="button">
                <span className="max-w-40 truncate">{label}</span>
                <HugeiconsIcon
                    className="text-muted-foreground pointer-events-none size-4 shrink-0"
                    icon={ArrowDown01Icon}
                    strokeWidth={2}
                />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)] gap-0 p-1.5" sideOffset={6}>
                <Input
                    aria-label={base.searchAccounts.value}
                    className="mb-1.5 h-8 shrink-0"
                    onChange={(event) => setQuery(event.target.value)}
                    type="search"
                    value={query}
                />
                <div
                    ref={highlightList}
                    data-buttons="all"
                    className="dash-menu-list flex max-h-80 flex-col gap-0.5 overflow-y-auto"
                >
                    <Button
                        aria-pressed={filters.accounts.length === 0}
                        className={cn(ACCOUNT_ROW, filters.accounts.length === 0 && "font-medium")}
                        onClick={() => setFilters({ accounts: [] })}
                        type="button"
                        variant="ghost"
                    >
                        <span className="min-w-0 flex-1">{shell.allAccounts}</span>
                        {filters.accounts.length === 0 ? (
                            <HugeiconsIcon
                                className="text-app-ink shrink-0"
                                icon={Tick02Icon}
                                size={15}
                                strokeWidth={2}
                            />
                        ) : null}
                    </Button>
                    <Separator className="bg-app-rule my-1" />
                    {accounts
                        .filter((account) => matches(account.name))
                        .map((account) => {
                            const on = filters.accounts.includes(account.localId);
                            return (
                                <Button
                                    aria-pressed={on}
                                    className={ACCOUNT_ROW}
                                    key={account.localId}
                                    onClick={() =>
                                        setFilters({ accounts: toggledAccounts(filters.accounts, account.localId) })
                                    }
                                    type="button"
                                    variant="ghost"
                                >
                                    <AccountTile account={accountLook(account)} size="sm" />
                                    <span className={cn("min-w-0 flex-1", on && "font-medium")}>{account.name}</span>
                                    <span className="dash-figure text-muted-foreground text-app-caption">
                                        {money(balances.get(account.localId) ?? 0, ledger.currency)}
                                    </span>
                                    {on ? (
                                        <HugeiconsIcon
                                            className="text-app-ink shrink-0"
                                            icon={Tick02Icon}
                                            size={15}
                                            strokeWidth={2}
                                        />
                                    ) : null}
                                </Button>
                            );
                        })}
                </div>
            </PopoverContent>
        </Popover>
    );
}

function AccountControl() {
    const { ledger } = useDashboard();
    if (openAccounts(ledger.books).length < 2) {
        return null;
    }
    return <AccountSelect />;
}

function SectionTabs({ active }: { active: SectionId }) {
    const { sections, tabs } = useIntlayer("dashboard-insights-bar");
    return (
        <nav
            aria-label={sections.value}
            className="group/sections border-app-rule relative flex min-w-0 [scrollbar-width:none] items-center gap-6 overflow-x-auto border-b"
            ref={selectionRef}
        >
            {SECTIONS.map((section) => {
                const on = section.id === active;
                return (
                    <Link
                        // Otherwise the router also marks Overview as current on every section under it.
                        activeOptions={{ exact: true }}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                            "text-app-body relative inline-flex h-10 shrink-0 items-center font-medium whitespace-nowrap transition-colors focus-visible:-outline-offset-2",
                            on
                                ? "text-app-ink after:bg-app-ink after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 group-data-measured/sections:after:hidden"
                                : "text-muted-foreground hover:text-app-ink"
                        )}
                        key={section.id}
                        search={(prev) => ({ accounts: prev.accounts, period: prev.period })}
                        to={section.to}
                        viewTransition={viewTransition("dissolve")}
                    >
                        {tabs[section.id]}
                    </Link>
                );
            })}
            <span
                aria-hidden="true"
                className="bg-app-ink pointer-events-none absolute top-0 left-0 h-0.5"
                data-underline=""
            />
        </nav>
    );
}

function SectionSelect({ active }: { active: SectionId }) {
    const { sections, tabs } = useIntlayer("dashboard-insights-bar");
    const navigate = useNavigate();
    const options = SECTIONS.map((section) => ({ label: tabs[section.id].value, value: section.id }));
    const activeLabel = tabs[active].value;
    return (
        <Select
            items={options}
            onValueChange={(next) => {
                const picked = SECTIONS.find((section) => section.id === next);
                if (picked) {
                    void navigate({
                        search: (prev) => ({ accounts: prev.accounts, period: prev.period }),
                        to: picked.to,
                        viewTransition: viewTransition("dissolve"),
                    });
                }
            }}
            value={active}
        >
            <SelectTrigger aria-label={sections.value} className={cn(CONTROL, "min-w-0")}>
                <SelectValue placeholder={activeLabel}>{activeLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent align="start">
                {SECTIONS.map((section) => (
                    <SelectItem key={section.id} value={section.id}>
                        {tabs[section.id]}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** The page header band: title, scope and period controls, Add entry, and the section tabs. */
export function InsightsHeader() {
    const { phone, tab } = useInsightsLayout();
    const { nav } = useIntlayer("dashboard");
    const { filters } = useDashboard();
    const section = sectionOf(tab);
    // Reports carry their own range and Recap keeps its own month stepper.
    const ownPeriod = section === "reports" || section === "recap";
    let period: ReactNode = null;
    if (!ownPeriod) {
        period = section === "year" ? <YearNavigation /> : <PeriodNavigation span={filters.span} />;
    }
    if (phone) {
        return (
            <header className="flex min-w-0 flex-col">
                <div className="flex min-w-0 items-center gap-2 py-3">
                    <span className="text-app-heading min-w-0 truncate font-semibold">{nav.insights}</span>
                    <div className="ml-auto shrink-0">
                        <AddEntryButton />
                    </div>
                </div>
                <div className="flex min-w-0 items-center justify-between gap-3">
                    <SectionSelect active={section} />
                    <AccountControl />
                </div>
                {period === null ? null : <div className="mt-2 flex min-w-0 items-center [&>*]:w-full">{period}</div>}
            </header>
        );
    }
    return (
        <header className="flex min-w-0 flex-col">
            <div className="flex min-h-16 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <span className="text-app-heading me-auto min-w-0 truncate font-semibold">{nav.insights}</span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                    <AccountControl />
                    {period}
                    <AddEntryButton />
                </div>
            </div>
            <SectionTabs active={section} />
        </header>
    );
}
