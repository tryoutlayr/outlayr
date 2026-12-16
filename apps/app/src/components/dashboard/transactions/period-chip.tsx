import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Dashboard } from "@/components/dashboard/shell/dashboard";
import type { FilterPatch } from "@/components/dashboard/shell/filters";
import { customKeyOf, isCustomKey, periodOf, presetKeyOf } from "@/lib/dashboard-series-period";
import type { RangeChoice } from "@/lib/dashboard-series-period";

import { useDateFormat, usePeriodTitle, useRangeTitle } from "../home/format";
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

/** The page's period as the chip names it, with the range and preset behind the name. */
export function usePeriodChoice(search: PageSearch) {
    const dashboard = useDashboard();
    const { filters, ledger } = dashboard;
    const { filters: copy } = useIntlayer("dashboard");
    const { filters: words } = useIntlayer("dashboard-ledger");
    const date = useDateFormat();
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
    const short = () => {
        if (choice !== null) {
            return label();
        }
        const { key } = filters.period;
        return `${date.monthShort(key)} ${key.slice(0, 4)}`;
    };
    return { choice, label: label(), query, range, short: short() };
}

/** The transactions page reads its own query, so the shared picker writes through these params instead. */
export function usePeriodScope(search: PageSearch, setSearch: (patch: SearchPatch) => void) {
    const dashboard = useDashboard();
    const { filters, ledger } = dashboard;
    const { choice, label, query, range, short } = usePeriodChoice(search);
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
    return { choice, label, query, range, scoped, short };
}
