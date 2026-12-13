import { BottomSheetModal, BottomSheetTextInput, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { CurrencyPickerSheet } from "@/components/currency-picker-sheet";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { ROUNDED, Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { roundToMinorUnits } from "@/domain/money";
import { AMOUNT_CEILING, numpadToNumber } from "@/domain/numpad";
import { useMergedRef } from "@/hooks/use-merged-ref";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

const ASSET = 0;
const LIABILITY = 1;
const NAME_MAX = 60;
const TYPE_WIDTH = 168;
const FIT_CONTENT = { alignSelf: "stretch" } as const;
// Digits and one separator: a pasted "1.234,56" or "-100" would otherwise parse to a different amount.
const BALANCE_TEXT = /^\d*(?:[.,]\d*)?$/;

export interface NewAccountDraft {
    balance: number;
    currency: string;
    kind: "asset" | "liability";
    name: string;
}

interface NewAccountSheetProps {
    /** The entry's currency, and the sheet's own default. */
    currency: string;
    /** The spoken name, which seeds the name field. */
    entryName: string;
    /** False when nothing was written, so the button can come back. */
    onCreate: (draft: NewAccountDraft) => Promise<boolean>;
    ref?: Ref<BottomSheetModal>;
    /** Creating this account also files the entry, so the button says so. */
    saveEntry: boolean;
}

export function NewAccountSheet({ currency, entryName, onCreate, ref, saveEntry }: NewAccountSheetProps) {
    const t = useTranslation();
    const colors = useColors();
    const sheetSurface = useSheetSurface(colors.surfaceSecondary);
    const sheetBottom = useSheetBottomPadding(24);
    const currencyRef = useRef<BottomSheetModal>(null);
    const sheetRef = useRef<BottomSheetModal>(null);
    const setRefs = useMergedRef(sheetRef, ref);
    const [name, setName] = useState(entryName);
    const [kind, setKind] = useState(ASSET);
    const [code, setCode] = useState(currency);
    const [balanceText, setBalanceText] = useState("0");
    const [busy, setBusy] = useState(false);
    // Re-seeded on the closed-to-open edge, so a second spoken name never inherits the first one's edits.
    const [seed, setSeed] = useState({ currency, name: entryName });
    if (seed.currency !== currency || seed.name !== entryName) {
        setSeed({ currency, name: entryName });
        setName(entryName);
        setKind(ASSET);
        setCode(currency);
        setBalanceText("0");
    }

    const reset = () => {
        setName(entryName);
        setKind(ASSET);
        setCode(currency);
        setBalanceText("0");
        setBusy(false);
    };

    const submit = () => {
        if (busy || name.trim() === "") {
            return;
        }
        const magnitude = roundToMinorUnits(numpadToNumber(balanceText.replace(",", ".")), code);
        if (magnitude >= AMOUNT_CEILING) {
            return;
        }
        setBusy(true);
        void onCreate({
            balance: kind === LIABILITY ? -magnitude : magnitude,
            currency: code,
            kind: kind === LIABILITY ? "liability" : "asset",
            name: name.trim(),
        }).then((created) => {
            if (!created) {
                setBusy(false);
            }
        });
    };

    return (
        <>
            <BottomSheetModal
                backgroundStyle={{ backgroundColor: sheetSurface }}
                enableDynamicSizing
                enablePanDownToClose={!busy}
                keyboardBehavior="interactive"
                keyboardBlurBehavior="restore"
                onDismiss={reset}
                ref={setRefs}
            >
                <BottomSheetView style={{ paddingBottom: sheetBottom }}>
                    <SheetGestureRoot style={FIT_CONTENT}>
                        <View className="h-11 justify-center px-4">
                            <Text
                                accessibilityRole="header"
                                className="font-sans-semibold text-callout text-foreground text-center"
                            >
                                {t("accounts.nav.new")}
                            </Text>
                            <Pressable
                                accessibilityRole="button"
                                className="absolute top-0 right-4 bottom-0 justify-center active:opacity-60"
                                disabled={busy}
                                hitSlop={8}
                                onPress={() => sheetRef.current?.dismiss()}
                            >
                                <Text className="font-sans-semibold text-callout text-tint">{t("common.cancel")}</Text>
                            </Pressable>
                        </View>

                        <View className="bg-surface mx-4 overflow-hidden rounded-xl">
                            <Row label={t("accounts.field.name")}>
                                <BottomSheetTextInput
                                    accessibilityLabel={t("accounts.field.name")}
                                    autoCapitalize="words"
                                    autoCorrect={false}
                                    maxLength={NAME_MAX}
                                    onChangeText={setName}
                                    returnKeyType="done"
                                    style={[FIELD, { color: colors.foreground }]}
                                    value={name}
                                />
                            </Row>
                            <Hairline />
                            <Row label={t("voice.account.kind")}>
                                <View style={{ width: TYPE_WIDTH }}>
                                    <SegmentedControl
                                        onChange={setKind}
                                        options={[
                                            { label: t("transaction.account.title"), value: ASSET },
                                            { label: t("voice.account.liability"), value: LIABILITY },
                                        ]}
                                        value={kind}
                                    />
                                </View>
                            </Row>
                            <Hairline />
                            <Row label={t("accounts.field.currency")} onPress={() => currencyRef.current?.present()}>
                                <Text className="text-body text-muted">{code}</Text>
                            </Row>
                            <Hairline />
                            <Row label={t("voice.account.balance")}>
                                <BottomSheetTextInput
                                    accessibilityLabel={t("voice.account.balance")}
                                    keyboardType="decimal-pad"
                                    onChangeText={(next) => {
                                        if (BALANCE_TEXT.test(next)) {
                                            setBalanceText(next);
                                        }
                                    }}
                                    placeholder="0"
                                    placeholderTextColor={colors.muted}
                                    style={[FIELD, { color: colors.foreground }]}
                                    value={balanceText}
                                />
                            </Row>
                        </View>

                        <View className="px-4 pt-5">
                            <Button
                                className="rounded-full"
                                disabled={busy || name.trim() === ""}
                                fullWidth
                                onPress={submit}
                                size="md"
                                variant="primary"
                            >
                                {saveEntry ? t("voice.account.createAndSave") : t("voice.account.create")}
                            </Button>
                        </View>
                    </SheetGestureRoot>
                </BottomSheetView>
            </BottomSheetModal>

            <CurrencyPickerSheet
                onSelect={(next) => {
                    currencyRef.current?.dismiss();
                    setCode(next);
                }}
                ref={currencyRef}
                selected={code}
            />
        </>
    );
}

const FIELD = {
    flex: 1,
    fontFamily: ROUNDED,
    fontSize: 16,
    paddingVertical: 0,
    textAlign: "right",
} as const;

function Row({ children, label, onPress }: { children: ReactNode; label: string; onPress?: () => void }) {
    const content = (
        <>
            <Text className="text-body text-foreground">{label}</Text>
            <View className="flex-1 items-end">{children}</View>
        </>
    );
    if (onPress === undefined) {
        return <View className="min-h-12 flex-row items-center gap-3 px-3.5">{content}</View>;
    }
    return (
        <Pressable
            accessibilityRole="button"
            className="min-h-12 flex-row items-center gap-3 px-3.5 active:opacity-60"
            onPress={onPress}
        >
            {content}
        </Pressable>
    );
}

function Hairline() {
    const colors = useColors();
    return (
        <View
            className="ml-3.5"
            style={{ backgroundColor: withAlpha(colors.foreground, 0.07), height: StyleSheet.hairlineWidth }}
        />
    );
}
