import { DashboardPending } from "./pending";
import { DashboardShell } from "./shell/shell";
import { StatusBarsProvider } from "./shell/status";

export function RoutePending() {
    return (
        <StatusBarsProvider>
            <DashboardShell>
                <DashboardPending />
            </DashboardShell>
        </StatusBarsProvider>
    );
}
