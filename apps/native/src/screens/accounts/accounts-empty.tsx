import ArrowDataTransferHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/ArrowDataTransferHorizontalIcon";
import BankIcon from "@hugeicons-pro/core-stroke-rounded/BankIcon";
import BanknoteIcon from "@hugeicons-pro/core-stroke-rounded/BanknoteIcon";
import CreditCardIcon from "@hugeicons-pro/core-stroke-rounded/CreditCardIcon";
import UserMultipleIcon from "@hugeicons-pro/core-stroke-rounded/UserMultipleIcon";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { ActionRows } from "@/components/action-rows";
import { BANK_LINK_ROUTE, bankLinkRegion } from "@/domain/linked-banks";
import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useCreateAccount, useCreateLiability } from "@/hooks/use-pro-gate";
import { useRegionCode } from "@/hooks/use-region-code";
import { useTranslation } from "@/i18n/context";

import { NetAmount } from "./components/net-header";

export function AccountsEmpty({ currency }: { currency: string }) {
    const t = useTranslation();
    const router = useRouter();
    const createAccount = useCreateAccount();
    const createLiability = useCreateLiability();
    const banks = useBankEntry();
    const offersBank = bankLinkRegion(useRegionCode()) && banks.shown && banks.access !== "plan";
    const trackBankClick = useBankConnectEntry("accounts_empty", offersBank);

    const linkBank = () => {
        trackBankClick(false);
        router.push(BANK_LINK_ROUTE);
    };

    const accountRows = [
        {
            icon: BanknoteIcon,
            label: t("onboarding.accounts.cash"),
            onPress: () => router.push({ params: { kind: "cash" }, pathname: "/accounts/create" }),
            testID: "accounts-empty-cash",
        },
        {
            icon: BankIcon,
            label: t("accounts.empty.bankAccount"),
            onPress: offersBank ? linkBank : createAccount,
            testID: "accounts-empty-bank",
        },
        {
            icon: CreditCardIcon,
            label: t("accounts.empty.cardOrLoan"),
            onPress: createLiability,
            testID: "accounts-empty-liability",
        },
    ];
    const peopleRows = [
        {
            icon: ArrowDataTransferHorizontalIcon,
            label: t("debts.add.owe"),
            onPress: () => router.push("/debts/owe"),
            testID: "accounts-empty-owe",
        },
        {
            icon: UserMultipleIcon,
            label: t("debts.add.person"),
            onPress: () => router.push({ params: { verb: "lent" }, pathname: "/debts/new" }),
            testID: "accounts-empty-lent",
        },
    ];

    return (
        <View className="px-5 pt-6">
            <NetAmount amount={0} currency={currency} exact eyebrow={t("accounts.net.eyebrow")} />
            <View className="gap-8 pt-8">
                <ActionRows rows={accountRows} title={t("accounts.title")} />
                <ActionRows rows={peopleRows} title={t("debts.people")} />
            </View>
        </View>
    );
}
