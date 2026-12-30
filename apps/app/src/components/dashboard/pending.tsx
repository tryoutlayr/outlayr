import { useTimeout } from "@outlayr/shared/timeout";
import { useLocation } from "@tanstack/react-router";
import { Suspense, lazy, useState } from "react";
import type { ComponentType, LazyExoticComponent } from "react";

import { sectionOf } from "./shell/section";
import type { Section } from "./shell/section";

const SKELETON_HOLD_MS = 150;

const HomePending = lazy(async () => {
    const pending = await import("./home/home-pending");
    return { default: pending.HomePending };
});
const AccountsPending = lazy(async () => {
    const pending = await import("./accounts/accounts-pending");
    return { default: pending.AccountsPending };
});
const SettingsPending = lazy(async () => {
    const pending = await import("./settings/settings-layout");
    return { default: pending.SettingsPending };
});
const InsightsPending = lazy(async () => {
    const pending = await import("./insights/insights-pending");
    return { default: pending.InsightsPending };
});
const RecurringPending = lazy(async () => {
    const pending = await import("./recurring/recurring-pending");
    return { default: pending.RecurringPending };
});
const RulesPending = lazy(async () => {
    const pending = await import("./rules/rules-pending");
    return { default: pending.RulesPending };
});
const GoalsPending = lazy(async () => {
    const pending = await import("./goals/goals-pending");
    return { default: pending.GoalsPending };
});
const BudgetsPending = lazy(async () => {
    const pending = await import("./budgets/budgets-pending");
    return { default: pending.BudgetsPending };
});
const DebtsPending = lazy(async () => {
    const pending = await import("./debts/debts-pending");
    return { default: pending.DebtsPending };
});
const InstallmentsPending = lazy(async () => {
    const pending = await import("./installments/installments-pending");
    return { default: pending.InstallmentsPending };
});
const ImportPending = lazy(async () => {
    const pending = await import("./import/import-pending");
    return { default: pending.ImportPending };
});
const TransactionsPending = lazy(async () => {
    const pending = await import("./transactions/transactions-pending");
    return { default: pending.TransactionsPending };
});

// A quick first sync after sign-in lands inside the hold, so the skeleton never loads, renders or measures.
function useHeld() {
    const [held, setHeld] = useState(true);
    useTimeout(() => setHeld(false), SKELETON_HOLD_MS, undefined);
    return held;
}

const PENDING: Record<Section, LazyExoticComponent<ComponentType>> = {
    accounts: AccountsPending,
    budgets: BudgetsPending,
    debts: DebtsPending,
    goals: GoalsPending,
    import: ImportPending,
    insights: InsightsPending,
    installments: InstallmentsPending,
    recurring: RecurringPending,
    rules: RulesPending,
    settings: SettingsPending,
    transactions: TransactionsPending,
};

export function DashboardPending() {
    const section = useLocation({ select: (location) => sectionOf(location.pathname) });
    const held = useHeld();
    if (held) {
        return null;
    }
    const Pending = section === null ? HomePending : PENDING[section];
    return (
        <Suspense fallback={null}>
            <Pending />
        </Suspense>
    );
}
