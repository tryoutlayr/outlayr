import { BottomSheetModal, BottomSheetScrollView } from "@expo/ui/community/bottom-sheet";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { use, useRef } from "react";
import type { Ref } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { AmountsHiddenContext, FlowAmount } from "@/components/amount-text";
import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { setRunwayAccount } from "@/data/runway";
import type { RunwayAccount } from "@/data/runway";
import type { Database } from "@/db/client";
import { formatSignedAmount } from "@/domain/account-display";
import { currencySymbol, maskedAmount, symbolPrefix } from "@/domain/money";
import { LARGEST_STANDARD_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useLanguage, useTranslation } from "@/i18n/context";
import { mergeRefs } from "@/lib/merge-refs";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const SNAP_POINTS = Platform.OS === "android" ? ["80%"] : ["65%"];

interface AccountsSheetProps {
    accounts: readonly RunwayAccount[];
    currency: string;
    db: Database;
    ref?: Ref<BottomSheetModal>;
}

function groupTotal(accounts: readonly RunwayAccount[]) {
    return accounts.reduce((sum, account) => (account.included ? sum + account.balance : sum), 0);
}

export function AccountsSheet({ accounts, currency, db, ref }: AccountsSheetProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const m3 = useMaterialColors();
    const hidden = use(AmountsHiddenContext);
    const { showCents } = useDisplaySettings().state;
    const sheetSurface = useSheetSurface(colors.surface);
    const sheetBottom = useSheetBottomPadding(40);
    const sheetRef = useRef<BottomSheetModal>(null);
    const setRefs = mergeRefs(sheetRef, ref);
    const toggle = useAtomAction(setRunwayAccount);
    const android = Platform.OS === "android";
    const largeText = useAccessibilityTextSize();
    const accent = android ? m3.primary : colors.tint;
    const spending = accounts.filter((account) => account.group === "spending");
    const savings = accounts.filter((account) => account.group === "savings");
    const hairline = android ? m3.outlineVariant : colors.separator;
    const money = (amount: number) =>
        hidden ? maskedAmount(currency) : formatSignedAmount(amount, currency, showCents, language);
    const symbol = symbolPrefix(currencySymbol(currency));

    const group = (title: string, rows: readonly RunwayAccount[]) => {
        if (rows.length === 0) {
            return null;
        }
        return (
            <View className="pb-4">
                <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 py-2">
                    <Text
                        accessibilityRole="header"
                        className={cn(
                            "font-sans-semibold text-callout",
                            android ? "text-m3-on-surface" : "text-foreground"
                        )}
                    >
                        {title}
                    </Text>
                    <FlowAmount
                        amount={Math.abs(groupTotal(rows))}
                        className={cn("text-body tabular-nums", android ? "text-m3-on-surface-variant" : "text-muted")}
                        code={currency}
                        prefix={`${groupTotal(rows) < 0 ? "-" : ""}${symbol}`}
                        showCents={showCents}
                    />
                </View>
                <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
                {rows.map((account, index) => (
                    <View key={account.id}>
                        {index > 0 ? (
                            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
                        ) : null}
                        <Pressable
                            accessibilityLabel={`${account.name}, ${money(account.balance)}`}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: account.included }}
                            className="min-h-12 flex-row items-center gap-3 py-3 active:opacity-60"
                            onPress={() => toggle({ accountId: account.id, db, included: !account.included })}
                            testID={`runway-account-${account.id}`}
                        >
                            <View className={largeText ? "flex-1" : "flex-1 flex-row items-center gap-3"}>
                                <Text
                                    className={cn(
                                        "text-body",
                                        largeText ? "" : "flex-1",
                                        android ? "text-m3-on-surface" : "text-foreground"
                                    )}
                                    numberOfLines={2}
                                >
                                    {account.name}
                                </Text>
                                <FlowAmount
                                    amount={Math.abs(account.balance)}
                                    className={cn(
                                        "text-body tabular-nums",
                                        android ? "text-m3-on-surface-variant" : "text-muted"
                                    )}
                                    code={currency}
                                    prefix={`${account.balance < 0 ? "-" : ""}${symbol}`}
                                    showCents={showCents}
                                />
                            </View>
                            <View className="w-5 items-center">
                                {account.included ? (
                                    <HugeiconsIcon color={accent} icon={Tick02Icon} size={20} strokeWidth={2.4} />
                                ) : null}
                            </View>
                        </Pressable>
                    </View>
                ))}
            </View>
        );
    };

    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: sheetSurface }}
            enableDynamicSizing={false}
            enablePanDownToClose
            ref={setRefs}
            snapPoints={SNAP_POINTS}
        >
            <SheetGestureRoot fill>
                <View className="min-h-11 justify-center px-4">
                    <Text
                        accessibilityRole="header"
                        className="font-sans-semibold text-callout text-foreground text-center"
                        maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                    >
                        {t("accounts.title")}
                    </Text>
                    <Pressable
                        accessibilityLabel={t("common.done")}
                        accessibilityRole="button"
                        className="absolute top-0 right-4 bottom-0 justify-center active:opacity-60"
                        hitSlop={8}
                        onPress={() => sheetRef.current?.dismiss()}
                        testID="runway-accounts-done"
                    >
                        <Text
                            className="font-sans-semibold text-callout"
                            maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                            style={{ color: accent }}
                        >
                            {t("common.done")}
                        </Text>
                    </Pressable>
                </View>
                <BottomSheetScrollView
                    contentContainerStyle={{ paddingBottom: sheetBottom, paddingHorizontal: 16, paddingTop: 8 }}
                    showsVerticalScrollIndicator={false}
                    style={{ flex: 1 }}
                >
                    {group(t("runway.spendingAccounts"), spending)}
                    {group(t("runway.sheet.savings"), savings)}
                    <Text className="text-footnote text-muted leading-snug">{t("runway.sheet.footer")}</Text>
                </BottomSheetScrollView>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}
