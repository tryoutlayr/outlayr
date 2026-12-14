import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Sheet } from "panelui-web/sheet";
import { Tabs } from "panelui-web/tabs";
import { Suspense, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDateFormat, usePeriodHeading, usePeriodTitle } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { LazyPeriodPicker, warmPeriodPicker } from "@/components/dashboard/shell/lazy-period-picker";
import { periodKeysOf } from "@/components/dashboard/shell/period-keys";
import { IconButton } from "@/components/ui/icon-button";
import { MenuContent } from "@/components/ui/menu-content";
import { SheetContent } from "@/components/ui/sheet-content";
import { Sidebar } from "@/components/ui/sidebar";
import { periodTotal } from "@/lib/dashboard-series-ledger";
import { isCustomKey, lastMonthIn, periodOf, rangeKindOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { RangeKind } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";

const SHEET_ROW = "hover:bg-app-hover flex h-app-row w-full shrink-0 items-center gap-2 rounded-app-md px-2";

export const CHIP =
    "app-control relative h-app-control rounded-app-sm border-app-edge bg-app-bg text-app-label gap-1.5 shadow-none not-data-pressed:[&>[data-slot=chip-check]]:-me-1.5 max-lg:after:absolute max-lg:after:-inset-x-0.5 max-lg:after:-inset-y-1.5";

type RangeTab = RangeKind | "month";

const isRangeTab = (value: unknown): value is RangeTab => value === "month" || value === "quarter" || value === "year";

function useRangeTab() {
    const { filters, setFilters } = useDashboard();
    const tab: RangeTab | null = isCustomKey(filters.range.key) ? null : (rangeKindOf(filters.range.key) ?? "month");
    const pick = (value: RangeTab) => {
        if (value !== tab) {
            setFilters({ range: value === "month" ? null : value });
        }
    };
    return { pick, tab };
}

function PeriodMenu({ children }: { children: ReactNode }) {
    const { filters: copy } = useIntlayer("dashboard");
    const { pick, tab } = useRangeTab();
    const [open, setOpen] = useState(false);
    // Menus open instantly: the picker's chunk starts with the bar, not on the first click.
    useOnMount(() => {
        warmPeriodPicker();
    });
    return (
        <Menu onOpenChange={setOpen} open={open}>
            <Menu.Trigger
                className="rounded-app-sm hidden min-w-0 items-center gap-2 lg:flex"
                onFocus={warmPeriodPicker}
                onPointerEnter={warmPeriodPicker}
            >
                {children}
            </Menu.Trigger>
            <Suspense fallback={null}>
                <MenuContent align="start" className="w-fit" sideOffset={8}>
                    <Menu.RadioGroup
                        className="mb-1 flex flex-row gap-1 border-b pb-1"
                        onValueChange={(value) => isRangeTab(value) && pick(value)}
                        value={tab}
                    >
                        <Menu.RadioItem closeOnClick value="month">
                            {copy.month}
                        </Menu.RadioItem>
                        <Menu.RadioItem closeOnClick value="quarter">
                            {copy.quarter}
                        </Menu.RadioItem>
                        <Menu.RadioItem closeOnClick value="year">
                            {copy.year}
                        </Menu.RadioItem>
                    </Menu.RadioGroup>
                    <LazyPeriodPicker onDone={() => setOpen(false)} />
                </MenuContent>
            </Suspense>
        </Menu>
    );
}

function PeriodRows({ onPick }: { onPick: (key: string) => void }) {
    const dashboard = useDashboard();
    const { filters, ledger } = dashboard;
    const { money } = useDisplayFormat();
    const title = usePeriodTitle(ledger.firstDayOfMonth, "");
    const keys = periodKeysOf(ledger, filters.currentKey);
    const periods = keys.map((key) => {
        const period = periodOf(key, ledger.firstDayOfMonth);
        const spent = periodTotal(ledger, filters, period, false);
        return { period, spent };
    });
    return (
        <>
            {periods.map(({ period, spent }) => {
                const on = period.key === filters.period.key && !isCustomKey(filters.range.key);
                return (
                    <button
                        aria-pressed={on}
                        className={`${SHEET_ROW} text-left`}
                        key={period.key}
                        onClick={() => onPick(period.key)}
                        type="button"
                    >
                        <span className={on ? "font-medium" : ""}>{title(period)}</span>
                        <span className="dash-figure text-muted-foreground text-app-label ml-auto">
                            {money(spent, ledger.currency)}
                        </span>
                        <HugeiconsIcon
                            className={on ? "text-app-tint" : "invisible"}
                            icon={Tick02Icon}
                            size={18}
                            strokeWidth={2}
                        />
                    </button>
                );
            })}
        </>
    );
}

function PeriodSheet({ children }: { children: ReactNode }) {
    const { filters, setFilters } = useDashboard();
    const { filters: copy } = useIntlayer("dashboard");
    const { spent } = useIntlayer("dashboard-home").kpi;
    const heading = usePeriodHeading();
    const { pick, tab } = useRangeTab();
    const [open, setOpen] = useState(false);
    return (
        <Sheet onOpenChange={setOpen} open={open}>
            <Sheet.Trigger className="rounded-app-sm min-h-app-control-lg flex min-w-0 items-center gap-2 lg:hidden">
                {children}
            </Sheet.Trigger>
            <SheetContent bar={{ title: copy.period }}>
                <div className="mx-4 mb-2 flex items-center justify-between gap-2">
                    <span aria-live="polite" className="text-app-body truncate font-medium">
                        {heading}
                    </span>
                    <PeriodSteps />
                </div>
                <Tabs className="mx-4 mb-2" onValueChange={(value) => isRangeTab(value) && pick(value)} value={tab}>
                    <Tabs.List className="w-full">
                        <Tabs.Trigger className="flex-1" value="month">
                            {copy.month}
                        </Tabs.Trigger>
                        <Tabs.Trigger className="flex-1" value="quarter">
                            {copy.quarter}
                        </Tabs.Trigger>
                        <Tabs.Trigger className="flex-1" value="year">
                            {copy.year}
                        </Tabs.Trigger>
                    </Tabs.List>
                </Tabs>
                <div className="text-muted-foreground text-app-caption flex justify-between ps-4 pe-11 pb-1">
                    <span>{copy.month}</span>
                    <span>{spent}</span>
                </div>
                <Sheet.Body className="px-2">
                    <PeriodRows
                        onPick={(key) => {
                            setFilters({
                                period: key === filters.currentKey ? null : key,
                                range: tab === "month" ? null : tab,
                            });
                            setOpen(false);
                        }}
                    />
                </Sheet.Body>
            </SheetContent>
        </Sheet>
    );
}

function PeriodTrigger({ children }: { children: ReactNode }) {
    return (
        <>
            <PeriodMenu>{children}</PeriodMenu>
            <PeriodSheet>{children}</PeriodSheet>
        </>
    );
}

function MonthTitle({ periodKey }: { periodKey: string }) {
    const date = useDateFormat();
    const year = periodKey.slice(0, 4);
    const [before, after] = date.monthYear(periodKey).split(year);
    return (
        <>
            {before}
            <span className="dash-figure text-app-hero font-medium">{year}</span>
            {after}
        </>
    );
}

function PeriodSteps() {
    const { filters, ledger, setFilters } = useDashboard();
    const { next, previous } = useIntlayer("dashboard-insights-bar");
    const { currentKey, range } = filters;
    const move = (step: number) => {
        const key = shiftPeriodKey(range.key, step);
        if (isCustomKey(key)) {
            setFilters({ period: null, range: key });
            return;
        }
        const shifted = lastMonthIn(periodOf(key, ledger.firstDayOfMonth), ledger.firstDayOfMonth);
        setFilters({ period: shifted >= currentKey ? null : shifted });
    };
    return (
        <div className="text-app-muted flex shrink-0 items-center">
            <IconButton
                className="max-lg:size-app-control-lg"
                icon={ArrowLeft01Icon}
                label={previous.value}
                onClick={() => move(-1)}
                size="sm"
            />
            <IconButton
                className="max-lg:size-app-control-lg"
                disabled={range.to >= ledger.today}
                icon={ArrowRight01Icon}
                label={next.value}
                onClick={() => move(1)}
                size="sm"
            />
        </div>
    );
}

export function PeriodPickerTitle() {
    const { filters, ledger } = useDashboard();
    const { nav } = useIntlayer("dashboard");
    const heading = usePeriodHeading();
    const { period, range } = filters;
    const month = range.key === period.key && ledger.firstDayOfMonth === 1;
    return (
        <div className="app-period-title flex min-w-0 items-center gap-1">
            <Sidebar.Trigger
                className="size-app-control-lg -ms-2 lg:hidden"
                collapseLabel={nav.close.value}
                expandLabel={nav.open.value}
            />
            <PeriodTrigger>
                <span className="text-app-heading max-lg:text-app-compact truncate font-semibold">
                    {month ? (
                        <>
                            <span className="max-lg:hidden">
                                <MonthTitle periodKey={period.key} />
                            </span>
                            <span className="lg:hidden">{heading}</span>
                        </>
                    ) : (
                        heading
                    )}
                </span>
                <HugeiconsIcon className="text-app-muted shrink-0 max-lg:hidden" icon={ArrowDown01Icon} size={18} />
            </PeriodTrigger>
            <div className="max-lg:hidden">
                <PeriodSteps />
            </div>
        </div>
    );
}

/** The period control and Add entry, beside the page title. */
export function HomeActions() {
    const { add } = useIntlayer("dashboard");
    const { open } = useAccountFlows();
    const heading = usePeriodHeading();
    return (
        <div className="flex min-w-0 items-center gap-2">
            <PeriodTrigger>
                <span className="app-control">
                    <HugeiconsIcon className="text-muted-foreground" icon={Calendar03Icon} size={16} />
                    {heading}
                    <HugeiconsIcon className="text-muted-foreground" icon={ArrowDown01Icon} size={14} />
                </span>
            </PeriodTrigger>
            <Button className="max-lg:hidden" onClick={() => open({ kind: "entry" })}>
                <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />
                {add.entry}
            </Button>
        </div>
    );
}
