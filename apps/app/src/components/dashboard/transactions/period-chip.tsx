import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "panelui-web/button";
import { Chip } from "panelui-web/chip";
import { useIntlayer } from "react-intlayer";

import { useWide } from "@/components/dashboard/insights/use-wide";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Dashboard } from "@/components/dashboard/shell/dashboard";
import type { FilterPatch } from "@/components/dashboard/shell/filters";
import { PeriodPopup } from "@/components/dashboard/shell/period-popup";
import { CHIP } from "@/components/dashboard/shell/top-bar";
import { customKeyOf, isCustomKey, periodOf, presetKeyOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { RangeChoice } from "@/lib/dashboard-series-period";

import { usePeriodTitle, useRangeTitle } from "../home/format";
import { rangeOf } from "./model";
import { pageQueryOf } from "./search";
import type { PageQuery, PageSearch, SearchPatch } from "./search";

const DAY_PRESETS = ["today", "week", "30d"] as const;

function choiceOf(query: PageQuery, range: { from: string; to: string } | null, dashboard: Dashboard) {
    if (query.span !== undefined) {
        return query.span;
    }
    if (range === null) {
        return null;
    }
    const key = customKeyOf(range.from, range.to);
    const { ledger } = dashboard;
    return DAY_PRESETS.find((preset) => presetKeyOf(preset, ledger, ledger.today) === key) ?? key;
}

function patchOf({ period, range }: FilterPatch, dashboard: Dashboard): SearchPatch {
    const { ledger } = dashboard;
    const cleared = { from: null, period: null, span: null, to: null } satisfies SearchPatch;
    if (range === undefined) {
        return { period: period ?? null };
    }
    if (range === null) {
        return { ...cleared, period: period ?? null };
    }
    if (range === "all" || range === "quarter" || range === "year") {
        return { ...cleared, span: range };
    }
    const key = isCustomKey(range) ? range : presetKeyOf(range, ledger, ledger.today);
    const days = periodOf(key, ledger.firstDayOfMonth);
    return { ...cleared, from: days.from, to: days.to };
}

interface PeriodChipProps {
    search: PageSearch;
    setSearch: (patch: SearchPatch) => void;
}

/** The page's period as the chip names it, with the range and preset behind the name. */
export function usePeriodChoice(search: PageSearch) {
    const dashboard = useDashboard();
    const { filters, ledger } = dashboard;
    const { filters: copy } = useIntlayer("dashboard");
    const { filters: words } = useIntlayer("dashboard-ledger");
    const monthTitle = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey);
    const rangeTitle = useRangeTitle();
    const query = pageQueryOf(search);
    const range = rangeOf({ custom: query.custom, key: filters.period.key, span: query.span }, ledger.firstDayOfMonth);
    const custom = query.custom.from !== undefined || query.custom.to !== undefined;
    const choice: RangeChoice | null = choiceOf(query, custom ? range : null, dashboard);
    const label = () => {
        switch (choice) {
            case null: {
                return monthTitle(filters.period);
            }
            case "all": {
                return words.allTime.value;
            }
            case "today": {
                return copy.range.today.value;
            }
            case "week": {
                return copy.range.thisWeek.value;
            }
            case "30d": {
                return copy.range.last30.value;
            }
            default: {
                return range === null ? words.allTime.value : rangeTitle(range);
            }
        }
    };
    return { choice, label: label(), query, range };
}

export function PeriodChip({ search, setSearch }: PeriodChipProps) {
    const dashboard = useDashboard();
    const { filters, ledger } = dashboard;
    const { choice, label, range } = usePeriodChoice(search);
    const { next, previous } = useIntlayer("dashboard-insights-bar");
    const wide = useWide();
    const days = range ?? { from: ledger.today, to: ledger.today };
    const scoped: Dashboard = {
        ...dashboard,
        filters: {
            ...filters,
            choice,
            range: periodOf(customKeyOf(days.from, days.to), ledger.firstDayOfMonth),
        },
        setFilters: (patch) => setSearch(patchOf(patch, dashboard)),
    };
    const trigger = <Chip className={`${CHIP} shrink-0`} data-pressed="" pressed size="lg" />;
    const face = (
        <>
            <HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} />
            {label}
            <HugeiconsIcon className="-me-1" icon={ArrowDown01Icon} strokeWidth={2} />
        </>
    );
    const picker = (
        <PeriodPopup align="start" render={trigger} scoped={scoped}>
            {face}
        </PeriodPopup>
    );
    if (!wide || !range || (choice !== null && choice !== "quarter" && choice !== "year")) {
        return picker;
    }
    const step = { month: 1, quarter: 3, year: 12 }[choice ?? "month"];
    const move = (months: number) => {
        const period = shiftPeriodKey(filters.period.key, months);
        setSearch({ period: period >= filters.currentKey ? null : period });
    };
    return (
        <div className="flex items-center gap-1">
            <Button aria-label={previous.value} onClick={() => move(-step)} size="icon-sm" variant="ghost">
                <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
            </Button>
            {picker}
            <Button
                aria-label={next.value}
                disabled={range.to >= ledger.today}
                onClick={() => move(step)}
                size="icon-sm"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowRight01Icon} size={16} />
            </Button>
        </div>
    );
}
