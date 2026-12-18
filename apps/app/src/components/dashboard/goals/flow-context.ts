import { createContext, useContext } from "react";

export type GoalFlow =
    | { kind: "create" }
    | { goalId: string; kind: "add" | "deadline" | "delete" | "edit" }
    | { account: string; currency?: string; kind: "unvalued" };

export const GoalFlowsContext = createContext<{ open: (flow: GoalFlow) => void }>({ open: () => undefined });

export const useGoalFlows = () => useContext(GoalFlowsContext);
