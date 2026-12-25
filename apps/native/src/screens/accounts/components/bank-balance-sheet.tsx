import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef } from "react";
import type { Ref } from "react";
import { View } from "react-native";

import { PresentedSheet, usePresentedSheet } from "@/components/presented-sheet";
import { SheetTitleBar } from "@/components/sheet-title-bar";
import { Text } from "@/components/text";
import { BANK_LINK_ROUTE } from "@/domain/linked-banks";
import type { LinkedBankAccount } from "@/domain/linked-banks";
import { useTranslation } from "@/i18n/context";

interface BankBalanceSheetProps {
    account: LinkedBankAccount | null;
    onClose: () => void;
    ref?: Ref<BottomSheetModal>;
}

export function BankBalanceSheet({ account, onClose, ref }: BankBalanceSheetProps) {
    const { presentation, sheet } = usePresentedSheet();

    return (
        <PresentedSheet {...sheet} ref={ref}>
            {account === null ? null : <BalanceBody account={account} key={presentation} onClose={onClose} />}
        </PresentedSheet>
    );
}

function BalanceBody({ account, onClose }: { account: LinkedBankAccount; onClose: () => void }) {
    const t = useTranslation();
    const router = useRouter();
    const pushed = useRef(false);

    const signIn = () => {
        if (pushed.current) {
            return;
        }
        // The sheet takes a beat to close; a second tap in that window would push the link screen again.
        pushed.current = true;
        onClose();
        router.push({ pathname: BANK_LINK_ROUTE, params: { q: account.institution, repair: account.id } });
    };

    return (
        <View>
            <SheetTitleBar onClose={onClose} title={t("accounts.bank.balanceTitle", { bank: account.institution })} />
            <View className="gap-4 px-5 pt-2">
                <Text className="text-muted text-body leading-snug">
                    {t("accounts.bank.balanceBody", { bank: account.institution })}
                </Text>
                <Button className="rounded-full" fullWidth onPress={signIn} size="lg" variant="primary">
                    {t("accounts.bank.signInTo", { bank: account.institution })}
                </Button>
            </View>
        </View>
    );
}
