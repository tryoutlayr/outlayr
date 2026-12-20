import { createContext, useContext } from "react";

export type NewVerb = "borrowed" | "bought" | "lent" | "sold";

export type PlanChoice = "keep" | "move";

export type NewDebtProblem = "rateMissing" | "saveFailed";

export interface MoveValues {
    accountId?: string | null;
    cross?: number | null;
    day: string;
    usd: number | null;
}

export interface NewDebtValues {
    amount: number | null;
    categoryId: string | null;
    currency: string;
    move: MoveValues;
    name: string;
    note: string;
    planChoice?: PlanChoice | null;
    planDay: string | null;
    problem?: NewDebtProblem | null;
    verb: NewVerb;
}

export type DebtFlow =
    | { draft?: NewDebtValues; kind: "new"; personId: string | null; verb: NewVerb }
    | { accountId: string; amount?: number; kind: "delete" | "pay" | "plan" | "rename" | "settle" };

export const DebtFlowsContext = createContext<{ open: (flow: DebtFlow) => void; reopen: (flow: DebtFlow) => void }>({
    open: () => undefined,
    reopen: () => undefined,
});

export const useDebtFlows = () => useContext(DebtFlowsContext);
