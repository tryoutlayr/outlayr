import { useTimers } from "@outlayr/shared/lifecycle";
import { useState } from "react";
import type { ReactNode } from "react";

import { InstallmentFlowsContext } from "./flow-context";
import type { InstallmentFlow } from "./flow-context";
import { InstallmentDialogs } from "./installment-dialogs";

export function InstallmentFlowsProvider({ children }: { children: ReactNode }) {
    const timers = useTimers();
    const restoreFocus = (id: string) => {
        timers.frame(() => {
            const buttons = document.querySelectorAll<HTMLElement>(`[data-installments-opener="${CSS.escape(id)}"]`);
            [...buttons].find((button) => button.getClientRects().length > 0)?.focus();
        });
    };
    const [dialog, setDialog] = useState<{ flow: InstallmentFlow; open: boolean; key: number } | null>(null);
    const open = (flow: InstallmentFlow) => setDialog((last) => ({ flow, key: (last?.key ?? 0) + 1, open: true }));
    return (
        <InstallmentFlowsContext value={{ open, restoreFocus }}>
            {children}
            {dialog ? (
                <InstallmentDialogs
                    key={dialog.key}
                    flow={dialog.flow}
                    open={dialog.open}
                    onClose={() => setDialog((last) => last && { ...last, open: false })}
                    onExited={() => setDialog((last) => (last?.open ? last : null))}
                />
            ) : null}
        </InstallmentFlowsContext>
    );
}
