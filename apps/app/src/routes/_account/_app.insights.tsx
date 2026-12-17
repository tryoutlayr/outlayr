import { Outlet, createFileRoute } from "@tanstack/react-router";

import { InsightsShell } from "@/components/dashboard/insights/shell/shell";

export const Route = createFileRoute("/_account/_app/insights")({ component: Insights });

function Insights() {
    return (
        <InsightsShell>
            <Outlet />
        </InsightsShell>
    );
}
