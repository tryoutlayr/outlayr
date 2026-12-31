import type { ReactNode } from "react";

import { DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** One line of a drawer: the label on the left and a control with no box on the right. */
export const QUIET_ROW = "grid! min-h-11 grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 border-b py-1";

export function Row({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center justify-between gap-3 border-b py-1.5 last:border-b-0">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 font-mono whitespace-nowrap tabular-nums">{children}</span>
        </div>
    );
}

// Base UI's trap only places focus when the dialog opens, and the check dialog swaps this field in later.
export const focusNode = (node: HTMLInputElement | null) => {
    node?.focus();
    node?.select();
};

export function FlowDialog({ children, head, label }: { children: ReactNode; head?: ReactNode; label: ReactNode }) {
    return (
        <>
            <DialogHeader>
                <div className="flex items-center gap-2">
                    {head}
                    <DialogTitle className="min-w-0 wrap-anywhere">{label}</DialogTitle>
                </div>
            </DialogHeader>
            {children}
        </>
    );
}

export function Fact({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center gap-2 border-b py-1.5 last:border-0">
            <span className="text-muted-foreground flex min-w-0 items-center gap-2 [&>svg]:flex-none">{label}</span>
            <span className="dash-figure ms-auto shrink-0 whitespace-nowrap">{children}</span>
        </div>
    );
}
