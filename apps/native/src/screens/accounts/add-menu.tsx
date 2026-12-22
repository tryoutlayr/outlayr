import { Stack, useRouter } from "expo-router";

import { toolbarIcon } from "@/components/toolbar-icons";
import type { AddRow } from "@/components/use-log-add-menu";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { BANK_LINK_ROUTE } from "@/domain/linked-banks";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useAccountCaps, useCreateAccount, useOpenPaywall } from "@/hooks/use-pro-gate";
import { useTranslation } from "@/i18n/context";
import type { AddSection } from "@/navigation/add-menu";
import { useNewDebtItems } from "@/screens/debts/use-new-debt-items";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomCommand } from "@/state/use-atom-command";
import { useTourSlotLead } from "@/tour/use-tour-slot-lead";

interface AddMenuActions {
    onCategoryLimit: () => void;
    onGoal: () => void;
    onOverallLimit: () => void;
}

/** What Balances can add: the header menu lists all of it, the button beside our tab bar one view at a time. */
export function useBalancesAddSections({ onCategoryLimit, onGoal, onOverallLimit }: AddMenuActions) {
    const t = useTranslation();
    const router = useRouter();
    const createAccount = useCreateAccount();
    const accountsCapped = useAccountCaps().accounts;
    const banks = useBankEntry();
    const openPaywall = useOpenPaywall();
    const debtItems = useNewDebtItems();

    const connectBank = () => {
        if (banks.access === "plan") {
            openPaywall("banks");
            return;
        }
        router.push(BANK_LINK_ROUTE);
    };
    const account: AddRow = {
        description: accountsCapped ? t("pro.col.pro") : undefined,
        icon: "building.columns",
        id: "account",
        label: t(banks.shown ? "accounts.add.manual" : "accounts.add.account"),
        onPress: createAccount,
    };
    const bank: AddRow = {
        description: banks.access === "plan" ? t("pro.col.pro") : undefined,
        icon: "link",
        id: "bank",
        label: t("accounts.add.connectBank"),
        onPress: connectBank,
    };

    const accounts: readonly AddSection[] = [
        banks.shown
            ? { id: "accounts", rows: [account, bank], title: t("accounts.title") }
            : { id: "accounts", rows: [account] },
        { id: "debts", rows: debtItems, title: t("debts.title") },
        { id: "goals", rows: [{ icon: "scope", id: "goal", label: t("goals.add"), onPress: onGoal }] },
    ];
    const categories: readonly AddSection[] = [
        {
            id: "limits",
            rows: [
                {
                    icon: "gauge.with.needle",
                    id: "category",
                    label: t("balances.add.categoryLimit"),
                    onPress: onCategoryLimit,
                },
                {
                    icon: "chart.pie",
                    id: "overall",
                    label: t("balances.add.overallLimit"),
                    onPress: onOverallLimit,
                },
            ],
            title: t("balances.add.limits"),
        },
    ];
    return { accounts, categories };
}

function toolbarAction(row: AddRow) {
    return (
        <Stack.Toolbar.MenuAction icon={row.icon} key={row.id} onPress={row.onPress} subtitle={row.description}>
            {row.label}
        </Stack.Toolbar.MenuAction>
    );
}

/** Returns the element, not a component: a toolbar only accepts its own element types as children. */
export function addToolbarMenu(label: string, sections: readonly AddSection[]) {
    return (
        <Stack.Toolbar.Menu accessibilityLabel={label}>
            <Stack.Toolbar.Icon {...toolbarIcon("add")} />
            {sections.flatMap((section) =>
                section.title === undefined
                    ? section.rows.map(toolbarAction)
                    : [
                          <Stack.Toolbar.Menu inline key={section.id} title={section.title}>
                              {section.rows.map(toolbarAction)}
                          </Stack.Toolbar.Menu>,
                      ]
            )}
        </Stack.Toolbar.Menu>
    );
}

/** Hidden with one account or none: there is nothing to order. */
export function useSortMenu(accountCount: number) {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const byHand = useMeta(db, "accountsByHand");
    const setBoolSetting = useAtomCommand(setBoolSettingCommand);
    const hidden = accountCount <= 1;
    // Declared before +, so it stacks above it in iPhone Duo's toolbar column.
    useTourSlotLead("balances.add", hidden ? 0 : 1);

    return (
        <Stack.Toolbar.Menu accessibilityLabel={t("balances.sort.prompt")} hidden={hidden}>
            <Stack.Toolbar.Icon {...toolbarIcon("reorder")} />
            <Stack.Toolbar.Menu inline title={t("balances.sort.prompt")}>
                <Stack.Toolbar.MenuAction
                    isOn={byHand}
                    onPress={() => setBoolSetting({ db, key: "accountsByHand", value: true })}
                >
                    {t("balances.sort.yours")}
                </Stack.Toolbar.MenuAction>
                <Stack.Toolbar.MenuAction
                    isOn={!byHand}
                    onPress={() => setBoolSetting({ db, key: "accountsByHand", value: false })}
                >
                    {t("balances.sort.balance")}
                </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
            <Stack.Toolbar.MenuAction icon="arrow.up.arrow.down" onPress={() => router.push("/accounts/reorder")}>
                {t("accounts.reorderTitle")}
            </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
    );
}
