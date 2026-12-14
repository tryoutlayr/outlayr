import { useOnMount } from "@outlayr/shared/lifecycle";
import { Dialog } from "panelui-web/dialog";
import { Suspense, lazy, useState } from "react";
import type { ReactNode } from "react";

import { DialogContent } from "@/components/ui/dialog-content";
import { warmChunk } from "@/lib/chunk-reload";

import { BudgetFlowsContext } from "./flow-context";
import type { BudgetFlow } from "./flow-context";

const loadBudgetDialogs = () => import("./budget-dialogs");
const BudgetDialogs = lazy(async () => {
    const { BudgetDialogs: dialogs } = await loadBudgetDialogs();
    return { default: dialogs };
});

interface OpenFlow {
    flow: BudgetFlow | null;
    open: boolean;
}

export function BudgetFlowsProvider({ children }: { children: ReactNode }) {
    const [{ flow, open }, setState] = useState<OpenFlow>({ flow: null, open: false });
    // A click on a budget must not wait on the network for its form.
    useOnMount(() => {
        warmChunk(loadBudgetDialogs);
    });
    const setFlow = (next: BudgetFlow | null) => setState((last) => ({ flow: next ?? last.flow, open: next !== null }));
    const value = { open: setFlow };
    return (
        <BudgetFlowsContext value={value}>
            {children}
            {/* Around the dialog, not inside: a first open waits for the form's chunk, never an empty frame. */}
            <Suspense fallback={null}>
                <Dialog onOpenChange={(next) => next || setFlow(null)} open={open}>
                    <DialogContent
                        className="[&_[data-slot=dialog-title]]:[overflow-wrap:anywhere] [&_[data-slot=dialog-title]]:whitespace-normal"
                        size="md"
                        variant="plain"
                    >
                        {flow ? <BudgetDialogs flow={flow} onClose={() => setFlow(null)} onSwitch={setFlow} /> : null}
                    </DialogContent>
                </Dialog>
            </Suspense>
        </BudgetFlowsContext>
    );
}
