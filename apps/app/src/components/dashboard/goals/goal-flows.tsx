import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { GoalFlowsContext } from "./flow-context";
import type { GoalFlow } from "./flow-context";
import { GoalFlowFrame } from "./goal-dialogs";

interface OpenFlow {
    flow: GoalFlow | null;
    instance: number;
    open: boolean;
}

export function GoalFlowsProvider({ children }: { children: ReactNode }) {
    const [{ flow, instance, open }, setState] = useState<OpenFlow>({ flow: null, instance: 0, open: false });
    const opener = useRef<HTMLElement | null>(null);
    const setFlow = (next: GoalFlow | null) => {
        if (next !== null && !open) {
            const active = document.activeElement;
            opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
        }
        setState((last) => ({
            flow: next ?? last.flow,
            instance: last.instance + (next && !last.open ? 1 : 0),
            open: next !== null,
        }));
    };
    const openerOf = () => opener.current;
    return (
        <GoalFlowsContext value={{ open: setFlow }}>
            {children}
            <GoalFlowFrame
                key={instance}
                flow={flow}
                onClose={() => setFlow(null)}
                onSwitch={setFlow}
                open={open}
                opener={openerOf}
            />
        </GoalFlowsContext>
    );
}
