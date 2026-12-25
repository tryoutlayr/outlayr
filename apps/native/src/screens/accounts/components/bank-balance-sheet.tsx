import { BottomSheetModal, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { Ref } from "react";
import { View } from "react-native";

import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { SheetTitleBar } from "@/components/sheet-title-bar";
import { Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { BANK_LINK_ROUTE } from "@/domain/linked-banks";
import type { LinkedBankAccount } from "@/domain/linked-banks";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useTranslation } from "@/i18n/context";

interface BankBalanceSheetProps {
    account: LinkedBankAccount | null;
    onClose: () => void;
    ref?: Ref<BottomSheetModal>;
}

export function BankBalanceSheet({ account, onClose, ref }: BankBalanceSheetProps) {
    const sheetSurface = useSheetSurface();
    const [presentation, setPresentation] = useState(0);
    const sheetBottom = useSheetBottomPadding(28);

    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: sheetSurface }}
            enableDynamicSizing
            enablePanDownToClose
            onDismiss={() => setPresentation((count) => count + 1)}
            ref={ref}
        >
            <SheetGestureRoot style={{}}>
                <BottomSheetView style={{ paddingBottom: sheetBottom }}>
                    {account === null ? null : <BalanceBody account={account} key={presentation} onClose={onClose} />}
                </BottomSheetView>
            </SheetGestureRoot>
        </BottomSheetModal>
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
