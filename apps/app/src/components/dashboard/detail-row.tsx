import type { ReactNode } from "react";

export function DetailRow({ children, flow }: { children: ReactNode; flow?: string }) {
    return (
        <div
            className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5"
            data-flow={flow}
        >
            {children}
        </div>
    );
}
