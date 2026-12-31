import { Stack, useIsFocused, useNavigation, useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext, useState } from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AI_CONSENT_FEATURES, AiConsentActions } from "@/components/ai-consent";
import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { LinkRow } from "@/components/list/list-row";
import { Ori } from "@/components/ori";
import { SettingsCard } from "@/components/settings/settings-card";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useDatabase } from "@/contexts/local-data-context";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { legalUrl } from "@/lib/legal-url";
import { useEventListener, useOnChange, useWhen } from "@/lib/lifecycle";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
import { saveAiConsentCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const ORI_SIZE = 44;
const SHEET_BOTTOM = 28;

function useAppCovered(): boolean {
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    return covered || !lockOpen;
}

/** Opens the AI question over this page. It leaves when the app locks and comes back, unanswered, once it is open. */
export function useAiConsentQuestion() {
    const router = useRouter();
    const navigation = useNavigation();
    const focused = useIsFocused();
    const covered = useAppCovered();
    const [asking, setAsking] = useState(false);
    const open = () => router.push("/settings/ai-consent");

    // Back on this page with the app open means the sheet closed, whichever way it did.
    useEventListener(
        (listener) => navigation.addListener("focus", listener),
        () => {
            if (!covered) {
                setAsking(false);
            }
        },
        [navigation]
    );
    useOnChange([covered], ([nowCovered]) => {
        if (asking && focused && !nowCovered) {
            open();
        }
        return undefined;
    });

    return {
        ask: () => {
            setAsking(true);
            open();
        },
        asking,
    };
}

/** What the AI features send, asked before any of it is turned on. Closing it any way but Yes saves nothing. */
export function AiConsentSheet() {
    const db = useDatabase();
    const navigation = useNavigation();
    const t = useTranslation();
    const saveAiConsent = useAtomAction(saveAiConsentCommand);
    const [details, setDetails] = useState(false);
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const [actionsHeight, setActionsHeight] = useState(0);
    const covered = useAppCovered();
    const title = t(details ? "aiConsent.details" : "settings.privacy.ai");
    const header = Platform.OS === "android" ? SHEET_HEADER_HEIGHT : headerHeight;

    // A native sheet draws above the app lock, so it would stay answerable while locked.
    useWhen(covered, () => {
        if (navigation.canGoBack()) {
            navigation.goBack();
        }
        return undefined;
    });

    return (
        <View>
            <Stack.Screen options={{ title }} />
            <SheetHeader title={title} />
            <CloseToolbar placement="left" />
            {/* Also keeps the list off the first-child chain, where react-native-screens stretches it to the sheet. */}
            <View collapsable={false} style={{ height: Platform.OS === "ios" ? headerHeight : 0 }} />
            <ScrollView
                contentContainerStyle={{ paddingHorizontal: 16 }}
                contentInsetAdjustmentBehavior="never"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                style={{ maxHeight: height - insets.top - SHEET_CARD_GAP - header - actionsHeight }}
            >
                {details ? <WhatIsSent /> : <Question onDetails={() => setDetails(true)} />}
            </ScrollView>
            <View
                className="px-4 pt-2"
                onLayout={({ nativeEvent }) => setActionsHeight(nativeEvent.layout.height)}
                style={{ paddingBottom: sheetBottom }}
            >
                <AiConsentActions
                    ask="general"
                    onAnswer={(allowed) => {
                        if (allowed) {
                            saveAiConsent({ allowed, db });
                        }
                        navigation.goBack();
                    }}
                />
            </View>
        </View>
    );
}

function Question({ onDetails }: { onDetails: () => void }) {
    const t = useTranslation();
    return (
        <>
            <View className="flex-row items-center gap-2 px-1">
                <Ori pose="idea" size={ORI_SIZE} />
                <Text accessibilityRole="header" className="text-foreground font-sans-bold text-subtitle flex-1">
                    {t("aiConsent.title")}
                </Text>
            </View>
            <Text className="text-foreground text-subtitle px-1 pt-1 pb-3">{t("aiConsent.lead")}</Text>
            <SettingsCard>
                <LinkRow onPress={onDetails} title={t("aiConsent.details")} />
            </SettingsCard>
        </>
    );
}

function WhatIsSent() {
    const t = useTranslation();
    const { language } = useLanguage();
    return (
        <SettingsCard
            footer={t("aiConsent.fine")}
            footerLink={{
                label: t("aiConsent.privacy"),
                onPress: () => openInAppBrowser(legalUrl("privacy", language, "ai")),
            }}
        >
            {AI_CONSENT_FEATURES.map((feature) => (
                <LinkRow detail={t(feature.sends)} key={feature.title} title={t(feature.title)} />
            ))}
        </SettingsCard>
    );
}
