import { Dialog } from "panelui-web/dialog";
import { useState } from "react";
import type { ReactNode } from "react";

import { DialogContent } from "@/components/ui/dialog-content";

import { DebtDialogs } from "./debt-dialogs";
import { DebtFlowsContext } from "./flow-context";
import type { DebtFlow } from "./flow-context";

interface OpenFlow {
    flow: DebtFlow | null;
    open: boolean;
}

export function DebtFlowsProvider({ children }: { children: ReactNode }) {
    const [{ flow, open }, setState] = useState<OpenFlow>({ flow: null, open: false });
    const setFlow = (next: DebtFlow | null) => setState((last) => ({ flow: next ?? last.flow, open: next !== null }));
    const reopen = (next: DebtFlow) => setState((last) => (last.open ? last : { flow: next, open: true }));
    return (
        <DebtFlowsContext value={{ open: setFlow, reopen }}>
            {children}
            <Dialog onOpenChange={(next) => next || setFlow(null)} open={open}>
                <DialogContent
                    className="min-w-0 max-sm:max-w-[calc(100dvw-1rem)]! max-sm:[&_[data-slot=dialog-footer]]:flex-wrap"
                    size={flow?.kind === "delete" ? "md" : "lg"}
                >
                    {flow ? <DebtDialogs flow={flow} onClose={() => setFlow(null)} onSwitch={setFlow} /> : null}
                </DialogContent>
            </Dialog>
        </DebtFlowsContext>
    );
}
