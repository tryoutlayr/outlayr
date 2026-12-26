import { Host } from "@expo/ui";
import { List } from "@expo/ui/swift-ui";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";

import { groupedList } from "@/components/native/styles";
import { useTranslation } from "@/i18n/context";
import { useAddMenu } from "@/navigation/add-menu";
import { TabListClearance } from "@/navigation/tab-list";
import { DebtSections } from "@/screens/accounts/debt-sections";
import { GoalsSection } from "@/screens/accounts/goals-section";
import { InstallmentSection } from "@/screens/accounts/installment-list";
import { useAccountList } from "@/screens/accounts/use-account-list";
import { useGoalFlow } from "@/screens/balances/goal-flow";
import { useNewDebtItems } from "@/screens/debts/use-new-debt-items";
import { useColors } from "@/theme/use-colors";

import { isDebtsEmpty, isInstallmentsEmpty, MoneyToolEmpty } from "./money-tool-empty";

/** The Balances Accounts sections, on a plain list a focused destination can stand on. */
function ToolList({ children }: { children: ReactNode }) {
    const colors = useColors();

    return (
        <Host style={{ flex: 1 }} useViewportSizeMeasurement>
            {/* oxlint-disable-next-line outlayr/swiftui-list-grounds -- every Section below is shared and applies groupedRows itself */}
            <List modifiers={groupedList(colors)}>
                {children}
                <TabListClearance button />
            </List>
        </Host>
    );
}

export function GoalsScreen() {
    const { currency, goals } = useAccountList();
    const router = useRouter();
    const openGoal = (id: string) => router.push({ pathname: "/goals/[id]", params: { id } });
    const goalFlow = useGoalFlow();
    const t = useTranslation();
    const label = t("goals.add");
    useAddMenu({
        label,
        sections: [{ id: "goals", rows: [{ icon: "scope", id: "goal", label, onPress: goalFlow.start }] }],
    });

    return (
        <>
            {goals.length === 0 ? (
                <MoneyToolEmpty kind="goals" onPress={goalFlow.start} />
            ) : (
                <ToolList>
                    <GoalsSection currency={currency} goals={goals} onAdd={goalFlow.start} onOpen={openGoal} />
                </ToolList>
            )}
            {goalFlow.sheets}
        </>
    );
}

export function DebtsScreen() {
    const { currency, pushedDebtCount, debts } = useAccountList();
    const items = useNewDebtItems();
    const t = useTranslation();
    useAddMenu({
        label: t("debts.add.prompt"),
        sections: [{ id: "debts", rows: items.filter((item) => item.id !== "installments") }],
    });

    const add = items.find((item) => item.id === "owe");
    if (isDebtsEmpty(debts, pushedDebtCount) && add !== undefined) {
        return <MoneyToolEmpty kind="debts" onPress={add.onPress} />;
    }

    return (
        <ToolList>
            <DebtSections currency={currency} debts={debts} />
        </ToolList>
    );
}

export function InstallmentsScreen() {
    const { debts } = useAccountList();
    const items = useNewDebtItems();
    const t = useTranslation();
    useAddMenu({
        label: t("debts.add.prompt"),
        sections: [{ id: "installments", rows: items.filter((item) => item.id === "installments") }],
    });

    const add = items.find((item) => item.id === "installments");
    if (isInstallmentsEmpty(debts) && add !== undefined) {
        return <MoneyToolEmpty kind="installments" onPress={add.onPress} />;
    }

    return (
        <ToolList>
            <InstallmentSection debts={debts} showWhenEmpty />
        </ToolList>
    );
}
