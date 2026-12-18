import { useOnMount } from "@outlayr/shared/lifecycle";
import { Suspense, lazy, useState } from "react";
import type { ReactNode } from "react";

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
    const setFlow = (next: BudgetFlow | null) =>
        setState((last) => (next === null ? { flow: last.flow, open: false } : { flow: next, open: true }));
    const value = { open: setFlow };
    return (
        <BudgetFlowsContext value={value}>
            {children}
            {/* Around the dialog, not inside: a first open waits for the form's chunk, never an empty frame. */}
            {flow ? (
                <Suspense fallback={null}>
                    <BudgetDialogs
                        flow={flow}
                        onClose={() => setState((last) => ({ ...last, open: false }))}
                        onExited={() => setState((last) => (last.open ? last : { flow: null, open: false }))}
                        onSwitch={(next) => setState({ flow: next, open: true })}
                        open={open}
                    />
                </Suspense>
            ) : null}
        </BudgetFlowsContext>
    );
}
