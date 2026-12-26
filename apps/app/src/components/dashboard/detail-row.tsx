import type { ReactNode } from "react";

export function DetailRow({ children }: { children: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            {children}
        </div>
    );
}
