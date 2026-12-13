import { BottomSheetModal, BottomSheetScrollView } from "@expo/ui/community/bottom-sheet";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRef } from "react";
import type { Ref } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { cn } from "@/components/tw";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useBankAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { pickerOrder } from "@/domain/account-order";
import { useMergedRef } from "@/hooks/use-merged-ref";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

import { CategoryIconTile } from "./category-icon-tile";
import { Text } from "./text";

// One snap point opens Android's Compose sheet fully expanded, so it gets a taller second one to rest below.
const SNAP_POINTS = Platform.OS === "android" ? ["50%", "92%"] : ["50%"];
// Resting at half height, Android shows the sheet's top, so a centred empty state would sit below the fold.
const EMPTY_ALIGN = Platform.OS === "android" ? "pt-10" : "justify-center";

interface AccountPickerSheetProps {
    /** Narrows the list; every bank account when omitted. */
    accounts?: readonly Account[];
    allowNone?: boolean;
    /** A name with no account behind it: offers creating one above the list. */
    createName?: string | null;
    db: Database;
    noneLabel?: string;
    onCreate: () => void;
    /** Fires on a swipe-dismiss too, so a presenter can undo whatever it did to open this. */
    onDismiss?: () => void;
    onSelect: (account: Account | null) => void;
    ref?: Ref<BottomSheetModal>;
    selectedId: string | null;
    /** Best guesses for a name that matched no account, in order; the first is highlighted. */
    suggestedIds?: readonly string[];
}

export function AccountPickerSheet({
    accounts: only,
    db,
    selectedId,
    onSelect,
    onCreate,
    createName,
    suggestedIds,
    ref,
    allowNone = true,
    noneLabel,
    onDismiss,
}: AccountPickerSheetProps) {
    const t = useTranslation();
    const colors = useColors();
    const sheetSurface = useSheetSurface(colors.surfaceSecondary);
    const bankAccounts = useBankAccounts(db);
    const accounts = pickerOrder(only ?? bankAccounts, useMeta(db, "accountsByHand"));
    const suggested = (suggestedIds ?? []).flatMap((id) => accounts.find((account) => account.id === id) ?? []);
    const rest = accounts.filter((account) => !(suggestedIds ?? []).includes(account.id));
    const sheetRef = useRef<BottomSheetModal>(null);
    const sheetBottom = useSheetBottomPadding(40);

    const setRefs = useMergedRef(sheetRef, ref);

    const pick = (account: Account | null) => {
        onSelect(account);
        sheetRef.current?.dismiss();
    };

    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: sheetSurface }}
            enableDynamicSizing={false}
            enablePanDownToClose
            onDismiss={onDismiss}
            ref={setRefs}
            snapPoints={SNAP_POINTS}
        >
            <SheetGestureRoot fill>
                <View className="h-11 justify-center px-4">
                    <Text
                        accessibilityRole="header"
                        className="font-sans-semibold text-callout text-foreground text-center"
                    >
                        {t("transaction.account.title")}
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        className="absolute top-0 right-4 bottom-0 justify-center active:opacity-60"
                        hitSlop={8}
                        onPress={() => sheetRef.current?.dismiss()}
                    >
                        <Text className="font-sans-semibold text-callout text-tint">{t("common.done")}</Text>
                    </Pressable>
                </View>

                {accounts.length === 0 && createName == null ? (
                    <View className={cn("flex-1 items-center gap-4 px-8 pb-16", EMPTY_ALIGN)}>
                        <Text className="text-callout text-muted text-center">{t("transaction.account.empty")}</Text>
                        <Pressable
                            accessibilityRole="button"
                            className="active:opacity-60"
                            hitSlop={8}
                            onPress={onCreate}
                        >
                            <Text className="font-sans-semibold text-callout text-tint">
                                {t("transaction.account.create")}
                            </Text>
                        </Pressable>
                    </View>
                ) : (
                    <BottomSheetScrollView
                        contentContainerStyle={{ padding: 16, paddingBottom: sheetBottom }}
                        showsVerticalScrollIndicator={false}
                        style={{ flex: 1 }}
                    >
                        <View className="bg-surface overflow-hidden rounded-xl">
                            {createName == null ? null : <CreateRow name={createName} onPress={onCreate} />}
                            {createName != null && (allowNone || suggested.length > 0 || rest.length > 0) ? (
                                <Hairline />
                            ) : null}
                            {allowNone ? (
                                <AccountRow
                                    account={null}
                                    noneLabel={noneLabel ?? t("transaction.account.none")}
                                    onPick={pick}
                                    selected={selectedId === null}
                                />
                            ) : null}
                            {allowNone && (suggested.length > 0 || rest.length > 0) ? <Hairline /> : null}
                            {suggested.length === 0 ? null : (
                                <>
                                    <View className="px-3.5 pt-3 pb-1">
                                        <Text className="font-sans-medium text-caption text-muted">
                                            {t("transaction.account.suggested")}
                                        </Text>
                                    </View>
                                    {suggested.map((account, index) => (
                                        <View key={account.id}>
                                            {index === 0 ? null : <Hairline />}
                                            <AccountRow
                                                account={account}
                                                highlighted={index === 0}
                                                noneLabel=""
                                                onPick={pick}
                                                selected={account.id === selectedId}
                                            />
                                        </View>
                                    ))}
                                </>
                            )}
                            {suggested.length > 0 && rest.length > 0 ? <Hairline /> : null}
                            {rest.map((account, index) => (
                                <View key={account.id}>
                                    {index === 0 ? null : <Hairline />}
                                    <AccountRow
                                        account={account}
                                        noneLabel=""
                                        onPick={pick}
                                        selected={account.id === selectedId}
                                    />
                                </View>
                            ))}
                        </View>
                    </BottomSheetScrollView>
                )}
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}

function Hairline() {
    const colors = useColors();
    return (
        <View
            className="ml-[58px]"
            style={{ backgroundColor: withAlpha(colors.foreground, 0.07), height: StyleSheet.hairlineWidth }}
        />
    );
}

function plusGlyph({ color, size }: { color: string; size: number }) {
    return <HugeiconsIcon color={color} icon={PlusSignIcon} size={size} strokeWidth={2.4} />;
}

function CreateRow({ name, onPress }: { name: string; onPress: () => void }) {
    const t = useTranslation();
    const colors = useColors();

    return (
        <Pressable
            accessibilityRole="button"
            className="flex-row items-center gap-3 py-[11px] pr-3.5 pl-3.5 active:opacity-60"
            onPress={onPress}
        >
            <CategoryIconTile color={colors.tint} glyph={plusGlyph} icon={null} size={28} />
            <Text className="font-sans-medium text-callout text-tint flex-1" numberOfLines={1}>
                {t("transaction.account.createNamed", { name })}
            </Text>
        </Pressable>
    );
}

function AccountRow({
    account,
    highlighted = false,
    noneLabel,
    selected,
    onPick,
}: {
    account: Account | null;
    highlighted?: boolean;
    noneLabel: string;
    selected: boolean;
    onPick: (account: Account | null) => void;
}) {
    const colors = useColors();
    const tint = account == null ? colors.muted : (account.imageColor ?? account.customColor ?? colors.foreground);

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={cn(
                "flex-row items-center gap-3 py-[11px] pr-3.5 pl-3.5 active:opacity-60",
                highlighted && "bg-surface-secondary"
            )}
            onPress={() => onPick(account)}
        >
            <CategoryIconTile
                color={tint}
                emoji={account?.emoji ?? null}
                icon={account?.icon ?? null}
                imageUri={account?.imageUri ?? null}
                size={28}
                type={selected ? "solid" : "stroke"}
            />
            <View className="flex-1">
                <Text className="font-sans-medium text-callout text-foreground" numberOfLines={1}>
                    {account?.name ?? noneLabel}
                </Text>
                {account ? (
                    <Text className="text-footnote text-muted" numberOfLines={1}>
                        {account.currency}
                    </Text>
                ) : null}
            </View>
            {selected ? <Text className="font-sans-bold text-income text-subtitle">✓</Text> : null}
        </Pressable>
    );
}
