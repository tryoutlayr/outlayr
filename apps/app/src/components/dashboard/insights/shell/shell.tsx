import type { ReactNode } from "react";

import { LeftOutNote } from "@/components/dashboard/left-out-note";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { leftOutBetween } from "@/lib/dashboard-series-ledger";
import { periodOf, priorSlice } from "@/lib/dashboard-series-period";

import { useInsightsLayout } from "../use-wide";
import { yearOfSpan } from "../year/model";
import { InsightsHeader } from "./header";
import { sectionOf } from "./sections";

/** The Insights shell: the page header band and section tabs around each screen. */
export function InsightsShell({ children }: { children: ReactNode }) {
    const { filters, ledger } = useDashboard();
    const section = sectionOf(useInsightsLayout().tab);
    // Every section but Year compares its period with the one before it.
    const periods =
        section === "year"
            ? [periodOf(yearOfSpan(filters.span.key, ledger.today), ledger.firstDayOfMonth)]
            : [filters.period, priorSlice(filters.period, ledger.today, ledger.firstDayOfMonth)];
    return (
        <div className="@container flex min-h-full min-w-0 flex-col px-4 pb-6 sm:px-6 lg:min-h-(--app-page)">
            <InsightsHeader />
            {/* A report has its own range, so it says it itself. */}
            {section === "reports" ? null : <LeftOutNote count={leftOutBetween(ledger, filters, ...periods).length} />}
            <main className="@container min-w-0 flex-1">{children}</main>
        </div>
    );
}
