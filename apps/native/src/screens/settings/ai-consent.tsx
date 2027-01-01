import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react/Hooks";
import * as Atom from "effect/reactivity/Atom";
import { randomUUID } from "expo-crypto";
import { Redirect, Stack, useIsFocused, useLocalSearchParams, useNavigation, useRoute, useRouter } from "expo-router";
import { HeaderHeightContext, StackActions } from "expo-router/react-navigation";
import { useContext, useId, useRef, useState } from "react";
import { AccessibilityInfo, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import type { ViewInstance } from "react-native";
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
import { isPad } from "@/lib/is-pad";
import { legalUrl } from "@/lib/legal-url";
import { useOnMount, useOnUnmount, useTimers, useWhen } from "@/lib/lifecycle";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
import { saveAiConsentCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const ORI_SIZE = 44;
const SHEET_BOTTOM = 28;
/** An iPad form sheet grows no taller, however tall the window is. */
const PAD_SHEET_HEIGHT = 720;

function useAppCovered(): boolean {
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    return covered || !lockOpen;
}

interface PendingQuestion {
    /** Each opening has its own, handed to its sheet. */
    id: string;
    /** The page that asked. */
    owner: string;
    /** The app locked over it, so no sheet is up. */
    suspended: boolean;
}

const questionAtom = Atom.make<PendingQuestion | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("ai-consent:question")
);

/** Opens the AI question over this page. It leaves when the app locks and comes back, unanswered, once it is open. */
export function useAiConsentQuestion() {
    const router = useRouter();
    const owner = useId();
    const focused = useIsFocused();
    const covered = useAppCovered();
    const [question, setQuestion] = useAtom(questionAtom);
    const mine = question?.owner === owner ? question : null;
    const open = () => {
        const id = randomUUID();
        setQuestion({ id, owner, suspended: false });
        router.push({ params: { question: id }, pathname: "/settings/ai-consent" });
    };
    useWhen(mine !== null && mine.suspended && focused && !covered, () => {
        open();
        return undefined;
    });
    return {
        ask: () => {
            if (mine === null) {
                open();
            }
        },
        asking: mine !== null,
    };
}

/** A link can name this route, so it only asks what a page did. */
export function AiConsentSheet() {
    const { question: id } = useLocalSearchParams<{ question?: string }>();
    const question = useAtomValue(questionAtom);
    const [asked] = useState(() => question !== null && !question.suspended && question.id === id);
    return asked && id !== undefined ? <QuestionSheet id={id} /> : <Redirect href="/settings/privacy" />;
}

/** What the AI features send, asked before any of it is turned on. Closing it any way but Yes saves nothing. */
function QuestionSheet({ id }: { id: string }) {
    const db = useDatabase();
    const navigation = useNavigation();
    const { key } = useRoute();
    const t = useTranslation();
    const setQuestion = useAtomSet(questionAtom);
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
    const room = height - insets.top - SHEET_CARD_GAP;
    const sheetHeight = isPad ? Math.min(room, PAD_SHEET_HEIGHT) : room;

    // However the sheet closes, the question goes with it, unless the lock is what closed it.
    useOnUnmount(() => setQuestion((question) => (question?.id === id && !question.suspended ? null : question)));
    // A native sheet draws above the app lock, so it would stay answerable while locked. Popped by key: a link may
    // have opened another screen over it.
    useWhen(covered, () => {
        setQuestion((question) => (question?.id === id ? { ...question, suspended: true } : question));
        navigation.dispatch({ ...StackActions.pop(), source: key, target: navigation.getState()?.key });
        return undefined;
    });
    if (covered) {
        return null;
    }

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
                style={{ maxHeight: sheetHeight - header - actionsHeight }}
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
                        // Before the sheet goes, or a lock in the same moment would ask again.
                        setQuestion(null);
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
    const first = useRef<ViewInstance>(null);
    const timers = useTimers();
    // The row that opened this list is gone, and with it the screen reader's place.
    useOnMount(() =>
        timers.frame(() => {
            if (first.current !== null) {
                AccessibilityInfo.sendAccessibilityEvent(first.current, "focus");
            }
        })
    );
    const { language } = useLanguage();
    return (
        <SettingsCard
            footer={t("aiConsent.fine")}
            footerLink={{
                label: t("aiConsent.privacy"),
                onPress: () => openInAppBrowser(legalUrl("privacy", language, "ai")),
            }}
        >
            {AI_CONSENT_FEATURES.map((feature, index) => (
                <View accessible key={feature.title} ref={index === 0 ? first : undefined}>
                    <LinkRow detail={t(feature.sends)} title={t(feature.title)} />
                </View>
            ))}
        </SettingsCard>
    );
}
