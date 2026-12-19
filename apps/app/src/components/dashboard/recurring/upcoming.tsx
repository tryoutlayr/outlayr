import type { ReactNode } from "react";

export function Foot({ children }: { children: ReactNode }) {
    return (
        <div className="text-muted-foreground text-app-label mt-auto flex flex-wrap items-center gap-2 py-3.5 ps-4 pe-6">
            {children}
        </div>
    );
}

export { upcomingView, UpcomingTimeline } from "./agenda";
