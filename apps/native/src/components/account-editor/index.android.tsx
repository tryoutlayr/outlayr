import { useAtomMount } from "@effect/atom-react/Hooks";
import Archive02Icon from "@hugeicons-pro/core-stroke-rounded/Archive02Icon";
import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import { useRef } from "react";
import { ScrollView, View } from "react-native";
import type { ScrollViewInstance, TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { CurrencyPickerSheet } from "@/components/currency-picker-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { IdentityHero } from "@/components/identity-hero";
import { SheetHeader, SheetHeaderIconButton, SheetHeaderTextButton } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { identityPickerResetAtom } from "@/contexts/identity-draft-context";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useTranslation } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";

import { AccountDetailsFields } from "./details-fields";
import { useAccountForm } from "./use-account-form";
import type { AccountEditorProps } from "./use-account-form";

const HERO_TOP = 8;

export default function AccountEditor(props: AccountEditorProps) {
    const t = useTranslation();
    const insets = useSafeAreaInsets();
    const keyboardHeight = useKeyboardHeight();
    const {
        archiveAccount,
        balanceSheet,
        canSave,
        currencySheet,
        deleteAccount,
        draft,
        failure,
        fields,
        lastFree,
        limitSheet,
        loanAmountSheet,
        loanPicker,
        loanTermDialog,
        name,
        openPicker,
        person,
        pickerOpen,
        primaryLabel,
        primaryPress,
        resetIdentity,
        tint,
        title,
        yieldRateDialog,
    } = useAccountForm(props);
    const nameRef = useRef<TextInputInstance>(null);
    const scrollRef = useRef<ScrollViewInstance>(null);

    useOnChange([fields.loan?.step], () => {
        scrollRef.current?.scrollTo({ animated: false, y: 0 });
    });

    useAtomMount(identityPickerResetAtom);

    // While the picker is up, a tap that reaches this sheet past it must not save, delete, or open a second picker.
    const pressHero = () => {
        if (!pickerOpen) {
            openPicker();
        }
    };

    return (
        <View className="bg-m3-surface-container-low flex-1">
            <SheetHeader title={title}>
                {archiveAccount == null ? null : (
                    <SheetHeaderIconButton
                        accessibilityLabel={t("accounts.archive")}
                        disabled={pickerOpen}
                        icon={Archive02Icon}
                        onPress={archiveAccount}
                    />
                )}
                {deleteAccount == null ? null : (
                    <SheetHeaderIconButton
                        accessibilityLabel={t("common.delete")}
                        destructive
                        disabled={pickerOpen}
                        icon={Delete02Icon}
                        onPress={deleteAccount}
                    />
                )}
                <SheetHeaderTextButton
                    disabled={!canSave || pickerOpen}
                    label={fields.loan === null ? t("common.save") : primaryLabel}
                    onPress={primaryPress}
                />
            </SheetHeader>

            <ScrollView
                contentContainerStyle={{ paddingBottom: insets.bottom + 24 + keyboardHeight }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                ref={scrollRef}
            >
                {/* A person is an initials tile, never a logo, emoji or photo. */}
                {person ? null : (
                    <View className="items-center pb-6" style={{ paddingTop: HERO_TOP }}>
                        <IdentityHero
                            color={tint}
                            emoji={draft.emoji}
                            icon={draft.icon}
                            income={false}
                            onPress={pressHero}
                            onReset={resetIdentity}
                            photoUri={draft.photoUri}
                            variant="transaction"
                        />
                    </View>
                )}

                <View className="px-4">
                    <InlineFailure message={failure} />
                    <AccountDetailsFields {...fields} name={name} nameFieldRef={nameRef} />
                    {lastFree ? (
                        <Text className="text-footnote text-muted px-1 pt-3">{t("accounts.lastFree")}</Text>
                    ) : null}
                </View>
            </ScrollView>

            <CurrencyPickerSheet {...currencySheet} />

            <AmountEntrySheet {...balanceSheet} />
            <AmountEntrySheet {...limitSheet} />
            <AmountEntrySheet {...loanAmountSheet} />
            <AccountPickerSheet {...loanPicker} />

            {yieldRateDialog}
            {loanTermDialog}
        </View>
    );
}
