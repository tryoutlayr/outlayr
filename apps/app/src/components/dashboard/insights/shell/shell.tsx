import type { ReactNode } from "react";

import { InsightsHeader } from "./header";

/** The Insights shell: the page header band and section tabs around each screen. */
export function InsightsShell({ children }: { children: ReactNode }) {
    return (
        <div className="@container flex min-h-full min-w-0 flex-col px-4 pb-6 sm:px-6">
            <InsightsHeader />
            <main className="@container min-w-0 flex-1">{children}</main>
        </div>
    );
}
