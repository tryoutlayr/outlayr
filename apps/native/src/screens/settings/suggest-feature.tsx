import type { KnownFeature } from "@outlayr/backend/confect/featureFinder";
import { router, Stack } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { useContext, useState } from "react";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppSymbol } from "@/components/app-symbol";
import { CloseToolbar } from "@/components/close-toolbar";
import { HEADER_HEIGHT } from "@/components/editor-style";
import { InlineFailure } from "@/components/form/inline-failure";
import { StepCta } from "@/components/import-sheet/step-cta";
import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { revealEntering } from "@/components/sentence/sentence-motion";
import { SettingsCard } from "@/components/settings/settings-card";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { Text, TextInput } from "@/components/text";
import { newId } from "@/domain/ids";
import { useLongWait } from "@/hooks/use-long-wait";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { APP_VERSION } from "@/lib/app-version";
import { useAuthSession } from "@/lib/auth-session";
import { heightDetent, LARGE_ONLY } from "@/lib/sheet-detents";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { rejectFeatureMatchCommand, submitFeatureRequestCommand } from "@/state/cloud-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

const MAX_TEXT = 1000;

const FEATURE_COPY = {
    debtDueDate: {
        detail: "settings.suggest.known.debtDueDate.detail",
        icon: "CalendarCheckOut01",
        title: "settings.suggest.known.debtDueDate.title",
    },
    debtInterest: {
        detail: "settings.suggest.known.debtInterest.detail",
        icon: "Percent",
        title: "settings.suggest.known.debtInterest.title",
    },
    entryAccount: {
        detail: "settings.suggest.known.entryAccount.detail",
        icon: "ArrowDataTransferHorizontal",
        title: "settings.suggest.known.entryAccount.title",
    },
    entryDate: {
        detail: "settings.suggest.known.entryDate.detail",
        icon: "Calendar03",
        title: "settings.suggest.known.entryDate.title",
    },
    entryTime: {
        detail: "settings.suggest.known.entryTime.detail",
        icon: "Clock01",
        title: "settings.suggest.known.entryTime.title",
    },
    installments: {
        detail: "settings.suggest.known.installments.detail",
        icon: "CreditCard",
        title: "settings.suggest.known.installments.title",
    },
} satisfies Record<KnownFeature, { detail: TranslationKey; icon: SettingsIconName; title: TranslationKey }>;

const FEATURE_DESTINATIONS = {
    debtDueDate: () => router.replace({ params: { verb: "borrowed" }, pathname: "/debts/new" }),
    debtInterest: () => router.replace({ params: { verb: "borrowed" }, pathname: "/debts/new" }),
    entryAccount: () => router.dismissTo("/"),
    entryDate: () => router.replace("/transactions/create"),
    entryTime: () => router.dismissTo("/"),
    installments: () => router.replace("/installments/new"),
} satisfies Record<KnownFeature, () => void>;

/**
 * Clears the iOS header drawn over the content. Not an automatic inset: React Native leaves that one out when it
 * limits the scroll, so closing the keyboard left the first label under the title.
 */
const HEADER_INSET = Platform.select({
    ios: {
        contentInset: { top: HEADER_HEIGHT },
        contentInsetAdjustmentBehavior: "never",
        contentOffset: { x: 0, y: -HEADER_HEIGHT },
    } as const,
});

function SuggestFrame({ children }: { children: ReactNode }) {
    const insets = useSafeAreaInsets();
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const { height: windowHeight } = useWindowDimensions();
    const [contentHeight, setContentHeight] = useState<number | null>(null);
    // One detent, re-declared as the content changes: UIKit applies a selected detent only once.
    const detents =
        contentHeight === null ? LARGE_ONLY : [heightDetent(HEADER_HEIGHT + contentHeight, windowHeight, insets)];
    return (
        <KeyboardAvoidingView
            behavior="padding"
            className="ios:bg-background android:bg-m3-surface flex-1"
            enabled={Platform.OS === "android"}
            keyboardVerticalOffset={headerHeight}
        >
            <Stack.Screen options={{ sheetAllowedDetents: detents, sheetGrabberVisible: true }} />
            <CloseToolbar placement="left" />
            {/* react-native-screens resizes a ScrollView on a formSheet's first-child chain to the whole sheet. */}
            <View collapsable={false} />
            <ScrollView
                {...HEADER_INSET}
                automaticallyAdjustKeyboardInsets
                className="flex-1"
                contentContainerClassName="gap-4 px-4 pt-3 pb-safe-offset-6"
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={(_, height) => setContentHeight(height)}
                showsVerticalScrollIndicator={false}
            >
                {children}
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

export function SuggestFeature() {
    const t = useTranslation();
    const { language } = useLanguage();
    const { profile } = useAuthSession();
    const haptics = useHaptics();
    const colors = useColors();
    const [wish, setWish] = useState("");
    const [reason, setReason] = useState("");
    const [notify, setNotify] = useState(false);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const [match, setMatch] = useState<KnownFeature | null>(null);
    const [sent, setSent] = useState(false);
    const [submissionId] = useState(newId);
    const slow = useLongWait(busy);

    const fail = (message: string) => {
        haptics("error");
        setFailure(message);
    };
    const submit = useAtomAction(
        submitFeatureRequestCommand,
        {
            onFailure: () => fail(t("settings.suggest.failed")),
            onSettled: () => setBusy(false),
            onSuccess: ({ feature, status }) => {
                if (status === "ok") {
                    haptics("success");
                    if (feature === null) {
                        setSent(true);
                    } else {
                        setMatch(feature);
                    }
                } else {
                    fail(t(status === "rateLimited" ? "settings.suggest.rateLimited" : "settings.suggest.failed"));
                }
            },
        },
        SILENT
    );
    const rejectMatch = useAtomAction(rejectFeatureMatchCommand, {}, SILENT);

    const send = () => {
        setFailure(null);
        setBusy(true);
        submit({
            appVersion: APP_VERSION,
            locale: language,
            notify: notify && profile !== null,
            osName: Platform.select({ android: "Android", ios: "iOS" }) ?? Platform.OS,
            osVersion: String(Platform.Version),
            reason,
            submissionId,
            wish,
        });
    };

    const sentence = [
        t("settings.suggest.wish"),
        wish.trim(),
        ...(reason.trim() ? [t("settings.suggest.reason"), reason.trim()] : []),
    ].join(" ");

    if (match !== null) {
        const copy = FEATURE_COPY[match];
        const showMatch = () => {
            setMatch(null);
            setSent(true);
            FEATURE_DESTINATIONS[match]();
        };
        const dismissMatch = () => {
            rejectMatch({ feature: match, submissionId });
            setMatch(null);
            setSent(true);
        };
        return (
            <SuggestFrame>
                <Animated.View className="gap-3" entering={revealEntering()}>
                    <Text className="text-foreground text-title font-sans-semibold">
                        {t("settings.suggest.matchTitle")}
                    </Text>
                    <SettingsCard>
                        <LinkRow detail={t(copy.detail)} icon={copy.icon} onPress={showMatch} title={t(copy.title)} />
                    </SettingsCard>
                    <StepCta label={t("settings.suggest.matchYes")} onPress={showMatch} />
                    <Button className="rounded-full" fullWidth onPress={dismissMatch} variant="secondary">
                        {t("settings.suggest.matchNo")}
                    </Button>
                    <Text className="text-muted text-footnote">{t("settings.suggest.matchFootnote")}</Text>
                </Animated.View>
            </SuggestFrame>
        );
    }

    if (sent) {
        return (
            <SuggestFrame>
                <Animated.View className="gap-3" entering={revealEntering()}>
                    <View className="flex-row items-center gap-2">
                        <AppSymbol name="checkmark.circle.fill" size={20} tintColor={colors.income} type="monochrome" />
                        <Text className="text-foreground text-title font-sans-semibold">
                            {t("settings.suggest.sent")}
                        </Text>
                    </View>
                    <Text className="text-muted text-body">{t("settings.suggest.echo", { sentence })}</Text>
                    <StepCta className="mt-4" label={t("common.done")} onPress={() => router.back()} />
                </Animated.View>
            </SuggestFrame>
        );
    }

    return (
        <SuggestFrame>
            <SentenceField
                autoFocus
                editable={!busy}
                onChangeText={setWish}
                prompt={t("settings.suggest.wish")}
                value={wish}
            />
            <SentenceField
                editable={!busy}
                onChangeText={setReason}
                prompt={t("settings.suggest.reason")}
                value={reason}
            />
            {profile ? (
                <SettingsCard footer={t("settings.suggest.privacyAccount")}>
                    <ToggleRow
                        detail={profile.email}
                        onValueChange={setNotify}
                        title={t("settings.suggest.notify")}
                        value={notify}
                    />
                </SettingsCard>
            ) : (
                <Text className="text-muted text-footnote px-1">{t("settings.suggest.privacy")}</Text>
            )}
            <View>
                <InlineFailure message={failure} />
                <StepCta
                    busy={busy}
                    busyLabel={slow ? t("settings.suggest.sending") : undefined}
                    disabled={wish.trim() === ""}
                    label={t("settings.suggest.send")}
                    onPress={send}
                />
            </View>
        </SuggestFrame>
    );
}

function SentenceField({
    prompt,
    value,
    onChangeText,
    autoFocus = false,
    editable,
}: {
    prompt: string;
    value: string;
    onChangeText: (value: string) => void;
    autoFocus?: boolean;
    editable: boolean;
}) {
    const colors = useColors();
    return (
        <View className="gap-1.5">
            <Text aria-hidden className="text-caption font-sans-bold text-muted px-1">
                {prompt}
            </Text>
            <TextInput
                accessibilityLabel={prompt}
                autoFocus={autoFocus}
                className="ios:bg-separator android:bg-m3-surface-container-high text-foreground text-body min-h-16 rounded-xl px-3 py-2.5"
                editable={editable}
                maxLength={MAX_TEXT}
                multiline
                onChangeText={onChangeText}
                placeholder="…"
                placeholderTextColor={colors.muted}
                scrollEnabled={false}
                selectionColor={colors.tint}
                style={{ borderCurve: "continuous" }}
                textAlignVertical="top"
                value={value}
            />
        </View>
    );
}
