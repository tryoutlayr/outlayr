import { createContext, useContext } from "react";

export interface PaymentDraft {
    day: string;
    feeAmount: number | null;
    feeOpen: boolean;
    openedAt: number;
    originalFee: number;
    originalRemaining: number;
    sourceId: string;
    typed: number | null | undefined;
    typedLeaves: number | null | undefined;
}

export type InstallmentFlow =
    | {
          draft?: PaymentDraft;
          fee?: boolean;
          installmentId?: string;
          kind: "deletePending" | "pay" | "payAll";
          planId: string;
      }
    | { installmentId: string; kind: "edit"; planId: string };

export const InstallmentFlowsContext = createContext<{
    open: (flow: InstallmentFlow) => void;
    restoreFocus: (id: string) => void;
}>({
    open: () => undefined,
    restoreFocus: () => undefined,
});

export const useInstallmentFlows = () => useContext(InstallmentFlowsContext);
