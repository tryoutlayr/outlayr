import { installmentAppsIn, installmentRegion } from "@outlayr/money/institution-map";
import { useRouter } from "expo-router";

import type { ActionMenuItem } from "@/components/action-menu";
import { DICTATE } from "@/components/use-log-add-button";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { useCanExchange } from "@/hooks/use-can-exchange";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useRegionCode } from "@/hooks/use-region-code";
import { useTranslation } from "@/i18n/context";
import { useNewDebtItems } from "@/screens/debts/use-new-debt-items";

type MenuSymbol = NonNullable<ActionMenuItem["icon"]>;

export interface AddRow {
    description?: string;
    icon: MenuSymbol;
    id: string;
    label: string;
    onPress: () => void;
}

export interface AddMenuGroup {
    description: string;
    label: string;
    icon: MenuSymbol;
    rows: readonly AddRow[];
}

export interface LogAddMenu {
    /** Nearest the + first: the menu is read from the button outward. */
    rows: readonly AddRow[];
    /** The farthest row, opening a submenu. */
    more: AddMenuGroup;
}

const NAMED_APPS = 3;

export function useLogAddMenu(): LogAddMenu {
    const router = useRouter();
    const t = useTranslation();
    const createAccount = useCreateAccount();
    const canTransfer = useBankAccounts(useDatabase()).length >= 2;
    const canExchange = useCanExchange();
    const debtItems = useNewDebtItems();
    const apps = installmentAppsIn(installmentRegion(useRegionCode()))
        .slice(0, NAMED_APPS)
        .map((app) => app.label);

    const debtRow = (id: string) => debtItems.find((item) => item.id === id);
    const installments = debtRow("installments");
    const people = ["liability", "lent", "owe"].flatMap((id) => debtRow(id) ?? []);

    const rows: AddRow[] = [
        {
            id: "transaction",
            label: t("log.add.transaction"),
            onPress: () => router.push("/transactions/create"),
            icon: "square.and.pencil",
        },
        ...(installments
            ? [
                  {
                      ...installments,
                      description:
                          apps.length > 0
                              ? t("log.add.installmentsApps", { apps: apps.join(", ") })
                              : t("log.add.installmentsAny"),
                  },
              ]
            : []),
        {
            id: "scan",
            label: t("log.add.scan"),
            onPress: () => router.push("/transactions/scan"),
            icon: "doc.text.viewfinder",
        },
        {
            id: "voice",
            label: t("log.add.voice"),
            onPress: () => router.push(DICTATE),
            icon: "mic",
        },
        ...(canTransfer
            ? [
                  {
                      description: t("log.add.transferHint"),
                      id: "transfer",
                      label: t("log.add.transfer"),
                      onPress: () => router.push("/transactions/transfers/create"),
                      icon: "arrow.left.arrow.right" as const,
                  },
              ]
            : []),
        ...(canExchange
            ? [
                  {
                      description: t("log.add.exchangeHint"),
                      id: "exchange",
                      label: t("log.add.exchange"),
                      onPress: () =>
                          router.push({ params: { exchange: "1" }, pathname: "/transactions/transfers/create" }),
                      icon: "arrow.left.arrow.right.circle" as const,
                  },
              ]
            : []),
    ];

    return {
        more: {
            description: t("log.add.moreHint"),
            label: t("log.add.more"),
            rows: [
                {
                    id: "account",
                    label: t("log.add.account"),
                    onPress: createAccount,
                    icon: "building.columns",
                },
                ...people,
            ],
            icon: "wallet.bifold",
        },
        rows,
    };
}

export function useKeypadMenu(expand: () => void): ActionMenuItem[] {
    const { rows, more } = useLogAddMenu();
    const t = useTranslation();
    return [
        { icon: "square.and.pencil", id: "transaction", label: t("log.add.fullForm"), onPress: expand },
        ...rows.filter(({ id }) => id !== "transaction" && id !== "voice" && id !== "scan"),
        ...more.rows,
    ];
}
