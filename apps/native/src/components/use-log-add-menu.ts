import ArrowDataTransferHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/ArrowDataTransferHorizontalIcon";
import ArrowDownLeft01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDownLeft01Icon";
import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import BankIcon from "@hugeicons-pro/core-stroke-rounded/BankIcon";
import ExchangeDollarIcon from "@hugeicons-pro/core-stroke-rounded/ExchangeDollarIcon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import MoreHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/MoreHorizontalIcon";
import ScanIcon from "@hugeicons-pro/core-stroke-rounded/ScanIcon";
import type { IconSvgElement } from "@hugeicons/react-native";
import { useRouter } from "expo-router";

import type { ActionMenuItem } from "@/components/action-menu";
import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";
import { DICTATE, ORI_FROM_ADD } from "@/domain/ori-open";
import { useCanExchange } from "@/hooks/use-can-exchange";
import { useCreateAccount } from "@/hooks/use-pro-gate";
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

export interface AddMenuRow extends AddRow {
    glyph: IconSvgElement;
    ori?: false;
}

export interface OriAddRow {
    id: string;
    label: string;
    onPress: () => void;
    ori: true;
}

export type LogAddRow = AddMenuRow | OriAddRow;

export interface LogAddMenu {
    /** Nearest the + first: the menu is read from the button outward. */
    money: readonly AddMenuRow[];
    capture: readonly LogAddRow[];
    /** The farthest row, opening a submenu. */
    more: {
        glyph: IconSvgElement;
        icon: MenuSymbol;
        label: string;
        rows: readonly AddMenuRow[];
    };
}

export function useLogAddMenu(): LogAddMenu {
    const router = useRouter();
    const t = useTranslation();
    const db = useDatabase();
    const createAccount = useCreateAccount();
    const canExchange = useCanExchange();
    const ori = useAiConsent(db) !== "declined";
    const debtItems = useNewDebtItems();

    const debtRow = (id: string) => debtItems.find((item) => item.id === id);
    const installments = debtRow("installments");
    const people = ["lent", "owe", "liability"].flatMap((id) => debtRow(id) ?? []);

    const money: AddMenuRow[] = [
        {
            glyph: ArrowUpRight01Icon,
            icon: "arrow.up.right",
            id: "expense",
            label: t("common.expense"),
            onPress: () => router.push("/transactions/create"),
        },
        {
            glyph: ArrowDownLeft01Icon,
            icon: "arrow.down.left",
            id: "income",
            label: t("common.income"),
            onPress: () => router.push({ params: { income: "1" }, pathname: "/transactions/create" }),
        },
        {
            glyph: ArrowDataTransferHorizontalIcon,
            icon: "arrow.left.arrow.right",
            id: "transfer",
            label: t("transfers.title"),
            onPress: () => router.push("/transactions/transfers/create"),
        },
    ];

    const capture: LogAddRow[] = [
        {
            glyph: ScanIcon,
            icon: "doc.text.viewfinder",
            id: "receipt",
            label: t("log.add.receipt"),
            onPress: () => router.push("/transactions/scan"),
        },
        {
            glyph: Mic01Icon,
            icon: "mic",
            id: "dictate",
            label: t("log.add.dictate"),
            onPress: () => router.push(DICTATE),
        },
        ...(ori
            ? [
                  {
                      id: "ori",
                      label: t("log.add.askOri"),
                      onPress: () => router.push(ORI_FROM_ADD),
                      ori: true as const,
                  },
              ]
            : []),
    ];

    const moreRows: AddMenuRow[] = [
        ...(canExchange
            ? [
                  {
                      glyph: ExchangeDollarIcon,
                      icon: "arrow.left.arrow.right.circle" as const,
                      id: "exchange",
                      label: t("log.add.exchange"),
                      onPress: () =>
                          router.push({ params: { exchange: "1" }, pathname: "/transactions/transfers/create" }),
                  },
              ]
            : []),
        ...(installments ? [installments] : []),
        ...people,
        {
            glyph: BankIcon,
            icon: "building.columns",
            id: "account",
            label: t("log.add.account"),
            onPress: createAccount,
        },
    ];

    return {
        capture,
        money,
        more: {
            glyph: MoreHorizontalIcon,
            icon: "ellipsis",
            label: t("log.add.more"),
            rows: moreRows,
        },
    };
}
