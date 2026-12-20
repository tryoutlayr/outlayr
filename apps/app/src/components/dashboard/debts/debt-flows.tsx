import { useState } from "react";
import type { ReactNode } from "react";

import { DebtDialogs } from "./debt-dialogs";
import { DebtFlowsContext } from "./flow-context";
import type { DebtFlow } from "./flow-context";

interface OpenFlow {
    flow: DebtFlow | null;
    open: boolean;
}

export function DebtFlowsProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<OpenFlow>({ flow: null, open: false });
    const setFlow = (next: DebtFlow | null) =>
        setState((last) => (next === null ? { flow: last.flow, open: false } : { flow: next, open: true }));
    const reopen = (next: DebtFlow) => setState((last) => (last.open ? last : { flow: next, open: true }));
    const clear = () => setState({ flow: null, open: false });
    return (
        <DebtFlowsContext value={{ open: setFlow, reopen }}>
            {children}
            {state.flow === null ? null : (
                <DebtDialogs
                    flow={state.flow}
                    onClose={() => setFlow(null)}
                    onExited={clear}
                    onSwitch={setFlow}
                    open={state.open}
                />
            )}
        </DebtFlowsContext>
    );
}
