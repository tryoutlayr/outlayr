import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { CursorUnit } from "./log-period-cursor";
import { cursorLabel } from "./log-period-cursor";

// Labels are the Swift `FilterType` raw values: SwiftUI renders the untranslated key itself, lowercase and all.
export type LogFilter = "all" | "type" | "day" | "week" | "month" | "category" | "recurring" | "transfers" | "upcoming";

/** "type" is the Log head's In and Out cells, so the filter menu and its chip never see it. */
export type LogMenuFilter = Exclude<LogFilter, "type">;

export const LOG_FILTER_ORDER: readonly LogMenuFilter[] = [
    "all",
    "day",
    "week",
    "month",
    "category",
    "recurring",
    "transfers",
    "upcoming",
];

export function filterPeriodUnit(filter: LogFilter): CursorUnit | null {
    switch (filter) {
        case "day": {
            return "day";
        }
        case "week": {
            return "week";
        }
        case "month": {
            return "month";
        }
        default: {
            return null;
        }
    }
}

export function filterHasMenu(filter: LogFilter): boolean {
    return filterPeriodUnit(filter) !== null || filter === "category";
}

export interface FilterScopeLabels {
    cursor: Date;
    zone?: LedgerZone;
    firstWeekday?: number;
}

export function filterDetail(filter: LogFilter, scope: FilterScopeLabels): string | null {
    const unit = filterPeriodUnit(filter);
    if (unit === null) {
        return null;
    }
    return cursorLabel(unit, scope.cursor, scope.firstWeekday ?? 1, undefined, scope.zone);
}
