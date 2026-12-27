import type { ReactNode } from "react";

import { LeftOutNote } from "@/components/dashboard/left-out-note";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { leftOutBetween } from "@/lib/dashboard-series-ledger";

import { InsightsHeader } from "./header";

/** The Insights shell: the page header band and section tabs around each screen. */
export function InsightsShell({ children }: { children: ReactNode }) {
    const { filters, ledger } = useDashboard();
    return (
        <div className="@container flex min-h-full min-w-0 flex-col px-4 pb-6 sm:px-6">
            <InsightsHeader />
            <LeftOutNote count={leftOutBetween(ledger, filters, filters.period)} />
            <main className="@container min-w-0 flex-1">{children}</main>
        </div>
    );
}
