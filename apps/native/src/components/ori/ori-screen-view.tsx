import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { Href } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import type { ReactNode, RefObject } from "react";
import {
    AccessibilityInfo,
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    useWindowDimensions,
    View,
} from "react-native";
import Animated from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ModalClose } from "@/components/modal-close";
import { ModalTitle } from "@/components/modal-title";
import { Text } from "@/components/text";
import { useKeyboardShown } from "@/components/transaction-form/stage/use-keyboard-shown";
import type { OriState } from "@/components/voice/ori-voice";
import type { GuideAnswer, OriGuide as Guide } from "@/domain/ori-guide";
import { oriWaits } from "@/domain/ori-open";
import type { OriParams } from "@/domain/ori-open";
import type { ResolvedVoiceDraft } from "@/domain/voice-entry";
import type { SuggestedVoiceFields, UnsavedWork } from "@/domain/voice-review";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { PhotoSource, VoiceFailure, VoicePhase } from "@/hooks/use-voice-entry";
import type { TranslatableKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";

import { OriEntryCard, OriFieldRow, OriTransferCard } from "./ori-card";
import { dockInset, OriDock } from "./ori-dock";
import type { OriInputHandle } from "./ori-dock";
import { FittingExamples, OriExamples } from "./ori-examples";
import { OriGuide } from "./ori-guide";
import { OriHeader } from "./ori-header";
import type { OriPhoto } from "./ori-header";
import { OriListening } from "./ori-listening";
import { OriNotice } from "./ori-notice";
import { OriPlan, planAction, planCount, planTitle } from "./ori-plan";
import type { BrandHandlers } from "./ori-plan";
import { OriStage, QUICK_IN } from "./ori-stage";
import { OriTodayView } from "./ori-today";
import type { TodayProps } from "./ori-today";
import { useOriMoney } from "./use-ori-money";

/** Between the text field and the keyboard. */
const DOCK_GAP = 10;
/** What Ori and the space around her take. */
const ORI_HEIGHT = 48;
/** Her greeting, which wraps to a second line once the text is large. */
const GREETING_HEIGHT = 126;

export const FAILURE_KEY = {
    cameraDenied: "receipt.failed.denied",
    denied: "voice.failed.denied",
    noCamera: "receipt.failed.noCamera",
    notConfigured: "voice.failed.notConfigured",
    notEntitled: "voice.failed.notEntitled",
    offline: "voice.failed.offline",
    provider: "voice.failed.provider",
    rateLimited: "voice.failed.rateLimited",
    silent: "voice.failed.silent",
    timeout: "voice.failed.timeout",
    unauthenticated: "voice.failed.unauthenticated",
    unclear: "voice.failed.unclear",
    unreadable: "receipt.failed.unreadable",
} as const satisfies Record<VoiceFailure, TranslatableKey>;

function oriStateOf(phase: VoicePhase): OriState {
    switch (phase.kind) {
        case "listening": {
            return "listening";
        }
        case "sending":
        case "thinking": {
            return "thinking";
        }
        case "answered":
        case "planned":
        case "review": {
            return "settled";
        }
        case "failed": {
            return "failed";
        }
        default: {
            return "idle";
        }
    }
}

interface OriAction {
    label: string;
    onPress: () => void;
}

interface Outcome {
    body?: string;
    examples?: boolean;
    guide?: Guide;
    /** A quieter way out than the button above it. */
    link?: OriAction;
    primary?: OriAction;
    secondary?: OriAction;
    title?: string;
}

type OutcomeHandlers = Pick<
    OriScreenViewProps,
    | "onAttach"
    | "onFixText"
    | "onListenAgain"
    | "onManual"
    | "onOpen"
    | "onOpenAgain"
    | "onPlan"
    | "onRetrySame"
    | "onSeePro"
    | "onSettings"
>;

/** The ends only a photo can come to. */
function photoOutcomeOf(phase: VoicePhase, handlers: OutcomeHandlers, t: TranslateFn): Outcome | null {
    const another = { label: t("voice.action.anotherPhoto"), onPress: () => handlers.onAttach("library") };
    const manual = { label: t("voice.action.manual"), onPress: handlers.onManual };
    if (phase.kind === "missed") {
        if (phase.handoff === "installments") {
            return {
                body: t("voice.miss.installments.body"),
                primary: { label: t("voice.action.plan"), onPress: handlers.onPlan },
                title: t("voice.miss.installments.title"),
            };
        }
        if (phase.miss === "noPurchase") {
            return { body: t("voice.miss.noPurchase.body"), primary: another, title: t("voice.miss.noPurchase.title") };
        }
        return phase.miss === "unreadable"
            ? {
                  body: t("voice.miss.unreadable.body"),
                  primary: another,
                  secondary: manual,
                  title: t("voice.miss.unreadable.title"),
              }
            : null;
    }
    if (phase.kind !== "failed") {
        return null;
    }
    if (phase.reason === "cameraDenied") {
        return {
            body: t(FAILURE_KEY.cameraDenied),
            primary: { label: t("voice.action.settings"), onPress: handlers.onSettings },
            secondary: another,
        };
    }
    return phase.reason === "noCamera" || phase.reason === "unreadable"
        ? { body: t(FAILURE_KEY[phase.reason]), primary: another, secondary: manual }
        : null;
}

/** How to do what they asked about. She offers to do it herself, and otherwise takes them there. */
function guideOutcomeOf(answer: GuideAnswer, handlers: OutcomeHandlers, t: TranslateFn): Outcome {
    if (answer.kind === "closest") {
        return {
            body: t("guide.none.body"),
            primary: { label: t("guide.none.action"), onPress: () => handlers.onOpen(answer.href) },
            title: t("guide.none.title"),
        };
    }
    const { guide } = answer;
    const { open, tell } = guide;
    const title = t(guide.title);
    const goThere =
        open === null
            ? undefined
            : { label: t("guide.action.open", { place: t(open.place) }), onPress: () => handlers.onOpen(open.href) };
    if (tell === null) {
        return { guide, primary: goThere, title };
    }
    const primary =
        tell === "photo"
            ? { label: t("receipt.action.camera"), onPress: () => handlers.onAttach("camera") }
            : {
                  label: t(tell.creates ? "guide.action.create" : "guide.action.do"),
                  onPress: () => handlers.onFixText(`${t(tell.start)} `),
              };
    return { guide, link: goThere, primary, title };
}

/** What the screen says when a request ends without a card, and the way on from there. */
function outcomeOf({
    entitled,
    guide,
    handlers,
    phase,
    photo,
    requestText,
    t,
}: {
    entitled: boolean;
    guide: GuideAnswer | null;
    handlers: OutcomeHandlers;
    phase: VoicePhase;
    photo: OriPhoto | null;
    requestText: string | null;
    t: TranslateFn;
}): Outcome | null {
    const photoOutcome = photoOutcomeOf(phase, handlers, t);
    if (photoOutcome !== null) {
        return photoOutcome;
    }
    if (guide !== null) {
        return guideOutcomeOf(guide, handlers, t);
    }
    if (phase.kind === "missed") {
        if (phase.miss === "offTopic") {
            return { examples: true, title: t("voice.miss.offTopic") };
        }
        if (phase.miss === "amount") {
            return {
                body: t("voice.miss.amount.body"),
                primary: { label: t("voice.action.speakAgain"), onPress: handlers.onListenAgain },
                secondary: { label: t("voice.action.fixText"), onPress: () => handlers.onFixText(requestText ?? "") },
                title: t("voice.miss.amount.title"),
            };
        }
        if (handlers.onOpenAgain !== null) {
            return {
                primary: { label: t("voice.open.again"), onPress: handlers.onOpenAgain },
                title: t("voice.open.title"),
            };
        }
        return {
            body: t("voice.miss.unsupported.body"),
            examples: true,
            title: t("voice.miss.unsupported.title"),
        };
    }
    if (phase.kind !== "failed") {
        return null;
    }
    const again =
        photo === null
            ? { label: t("voice.action.retry"), onPress: handlers.onListenAgain }
            : { label: t("common.retry"), onPress: handlers.onRetrySame };
    if (phase.reason === "offline" || phase.reason === "timeout") {
        return {
            body: phase.transcript === null ? undefined : t("voice.error.notSent"),
            primary: { label: t("common.retry"), onPress: handlers.onRetrySame },
            secondary: { label: t("voice.action.manual"), onPress: handlers.onManual },
            title: phase.reason === "offline" ? t("voice.error.offlineTitle") : t("voice.failed.timeout"),
        };
    }
    const body = t(FAILURE_KEY[phase.reason]);
    const manual = { label: t("voice.action.manual"), onPress: handlers.onManual };
    if (phase.reason === "notEntitled") {
        const seePro = { label: t("pro.action.see"), onPress: handlers.onSeePro };
        return { body, primary: entitled ? again : seePro, secondary: manual };
    }
    // Trying the mic again is still in the dock.
    const settings = { label: t("voice.action.settings"), onPress: handlers.onSettings };
    return { body, primary: phase.reason === "denied" ? settings : again, secondary: manual };
}

export interface OriQuestion {
    prompt: string;
    choices: readonly OriAction[];
}

function WorkActions({
    shown,
    question,
    onSave,
    saving,
}: Pick<OriScreenViewProps, "shown" | "question" | "onSave" | "saving">) {
    const t = useTranslation();
    const typing = useKeyboardShown();
    if (!shown || typing) {
        return null;
    }
    if (question) {
        return <QuickAnswers question={question} />;
    }
    return (
        <ActionStack
            disabled={saving || (shown.kind === "plan" && planCount(shown) === 0)}
            primary={{ label: shown.kind === "plan" ? planAction(shown, t) : t("voice.action.save"), onPress: onSave }}
            secondary={null}
        />
    );
}

function QuickAnswers({ question }: { question: OriQuestion }) {
    const large = useAccessibilityTextSize();
    return (
        <Animated.View className="gap-2 px-6 py-2" entering={QUICK_IN}>
            <Text className="text-foreground font-sans-semibold text-body">{question.prompt}</Text>
            <View className={large ? "gap-2" : "flex-row gap-3"}>
                {question.choices.map(({ label, onPress }) => (
                    <Pressable
                        key={label}
                        accessibilityRole="button"
                        className={
                            large
                                ? "bg-surface-tertiary min-h-12 justify-center rounded-full px-3 py-2"
                                : "bg-surface-tertiary min-h-12 flex-1 justify-center rounded-full px-3 py-2"
                        }
                        onPress={onPress}
                    >
                        <Text className="text-foreground text-body text-center">{label}</Text>
                    </Pressable>
                ))}
            </View>
        </Animated.View>
    );
}

function ActionStack({
    disabled,
    link,
    primary,
    secondary,
    stays = false,
}: {
    disabled?: boolean;
    link?: OriAction;
    primary: OriAction | null;
    secondary: OriAction | null;
    /** Kept over the keyboard. The rest step aside: a small screen has no room for them and the text field. */
    stays?: boolean;
}) {
    const typing = useKeyboardShown();
    if ((primary === null && secondary === null) || (typing && !stays)) {
        return null;
    }
    return (
        <Animated.View className="gap-3 px-6 pt-2 pb-2" entering={QUICK_IN}>
            {primary === null ? null : (
                <Button
                    className="rounded-full"
                    disabled={disabled}
                    fullWidth
                    onPress={primary.onPress}
                    size="lg"
                    variant="primary"
                >
                    {primary.label}
                </Button>
            )}
            {secondary === null ? null : (
                <Button
                    className="rounded-full"
                    disabled={disabled}
                    fullWidth
                    onPress={secondary.onPress}
                    size="lg"
                    variant="secondary"
                >
                    {secondary.label}
                </Button>
            )}
            {link === undefined ? null : (
                <Button className="rounded-full" fullWidth onPress={link.onPress} size="md" variant="ghost">
                    {link.label}
                </Button>
            )}
        </Animated.View>
    );
}

/** Ori in the middle, ready for a request. */
function OriWaiting({
    examples,
    onExample,
    onManual,
    onOpen,
    partial,
    phase,
    today,
    zone,
    inputText,
    photo,
}: Pick<OriScreenViewProps, "examples" | "onExample" | "onOpen" | "today" | "zone" | "inputText" | "photo"> & {
    onManual: (() => void) | null;
    partial: string;
    phase: VoicePhase["kind"];
}) {
    const t = useTranslation();
    const { fontScale } = useWindowDimensions();
    const [height, setHeight] = useState(0);
    const idle = onManual !== null && phase === "idle";
    const body =
        idle && today && today.result?.kind !== "nothing" ? (
            <OriTodayView
                {...today}
                result={inputText === "" && photo === null ? today.result : null}
                examples={examples}
                onExample={onExample}
                onOpen={onOpen}
                zone={zone}
            />
        ) : (
            <Pressable accessible={false} className="flex-1" onPress={Keyboard.dismiss}>
                <OriListening partial={partial} phase={phase} />
                {partial.trim() === "" ? (
                    <View className="px-6">
                        <FittingExamples
                            examples={examples}
                            onPick={onExample}
                            room={height - ORI_HEIGHT - GREETING_HEIGHT * Math.min(fontScale, LARGEST_TITLE_FONT_SCALE)}
                        />
                    </View>
                ) : null}
            </Pressable>
        );
    return (
        <>
            <View className="flex-1" onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
                {body}
            </View>
            {idle ? (
                <ActionStack primary={null} secondary={{ label: t("voice.action.manual"), onPress: onManual }} stays />
            ) : null}
        </>
    );
}

export interface OriScreenViewProps {
    accountName: (id: string) => string | null;
    answer: ReactNode;
    asksAccount: boolean;
    categoryName: (id: string) => string | null;
    closeDisabled?: boolean;
    entitled: boolean;
    examples: readonly string[];
    origin?: OriParams;
    fromName: string | null;
    /** The answer to "how do I", when that is what was asked. */
    guide: GuideAnswer | null;
    inputRef: RefObject<OriInputHandle | null>;
    inputText: string;
    level: SharedValue<number>;
    merchantMark: string | null;
    onAttach: (source: PhotoSource) => void;
    onCancel: () => void;
    question?: OriQuestion | null;
    onClose: () => void;
    onEditAccount: () => void;
    onEditAmount: () => void;
    onEditCategory: () => void;
    onEditDate: () => void;
    onEditDetails: () => void;
    onEditFrom: () => void;
    onEditMerchant: () => void;
    onEditSchedule: () => void;
    onEditTo: () => void;
    onExample: (text: string) => void;
    onFixText: (text: string) => void;
    onInputChange: (text: string) => void;
    onInputFocus: () => void;
    onListenAgain: () => void;
    onManual: () => void;
    /** Hands the photo of an installment order to the screen that sets up its plan. */
    onPlan: () => void;
    onOpen: (href: Href) => void;
    /** Null when nothing was asked to be opened. */
    onOpenAgain: (() => void) | null;
    onOpenUnsaved: () => void;
    onRetrySame: () => void;
    onSave: () => void;
    onSeePro: () => void;
    onSend: () => void;
    onSettings: () => void;
    onStartListening: () => void;
    onStop: () => void;
    onPressPlanRow: (key: string) => void;
    planBrands: BrandHandlers;
    overlay?: ReactNode;
    partial?: string;
    phase: VoicePhase;
    photo: OriPhoto | null;
    requestText: string | null;
    saving?: boolean;
    /** The card or plan that can be saved now. */
    shown: UnsavedWork | null;
    suggestions: SuggestedVoiceFields;
    toName: string | null;
    today?: TodayProps;
    unsaved: { count: number; next: UnsavedWork | null };
    /** The one being corrected while the next sentence is spoken or read. */
    waiting: UnsavedWork | null;
    zone: LedgerZone;
}

type OriDraftCardProps = Pick<
    OriScreenViewProps,
    | "accountName"
    | "asksAccount"
    | "categoryName"
    | "fromName"
    | "merchantMark"
    | "onEditAccount"
    | "onEditAmount"
    | "onEditCategory"
    | "onEditDate"
    | "onEditDetails"
    | "onEditFrom"
    | "onEditMerchant"
    | "onEditSchedule"
    | "onEditTo"
    | "toName"
    | "zone"
> & { draft: ResolvedVoiceDraft; marks: SuggestedVoiceFields };

function OriDraftCard({ accountName, draft, marks, zone, ...rest }: OriDraftCardProps) {
    if (draft.kind === "transfer") {
        return (
            <OriTransferCard
                accountName={accountName}
                draft={draft}
                fromName={rest.fromName}
                onAmount={rest.onEditAmount}
                onDate={rest.onEditDate}
                onDetails={rest.onEditDetails}
                onFrom={rest.onEditFrom}
                onTo={rest.onEditTo}
                showDateSuggested={marks.date}
                showFromSuggested={marks.from}
                showToSuggested={marks.to}
                toName={rest.toName}
                zone={zone}
            />
        );
    }
    return (
        <OriEntryCard
            accountName={accountName}
            asksAccount={rest.asksAccount}
            categoryName={rest.categoryName}
            draft={draft}
            mark={rest.merchantMark}
            onAccount={rest.onEditAccount}
            onAmount={rest.onEditAmount}
            onCategory={rest.onEditCategory}
            onDate={rest.onEditDate}
            onDetails={rest.onEditDetails}
            onMerchant={rest.onEditMerchant}
            onSchedule={rest.onEditSchedule}
            showCategorySuggested={marks.category}
            showDateSuggested={marks.date}
            zone={zone}
        />
    );
}

const arrivalOf = (phase: VoicePhase) =>
    phase.kind === "review" ? { order: phase.order, quotes: phase.quotes ?? [] } : null;

/** Large text needs the whole height to read, so there the buttons come after it instead of staying in view. */
function Body({ actions, children }: { actions: ReactNode; children: ReactNode }) {
    const largeText = useAccessibilityTextSize();
    return (
        <ScrollView
            contentContainerClassName="px-6 pt-5 pb-4"
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
        >
            {children}
            {largeText ? <View className="-mx-6 pt-4">{actions}</View> : null}
        </ScrollView>
    );
}

function UnsavedRow({
    onPress,
    unsaved: { count, next },
}: Pick<OriScreenViewProps, "unsaved"> & { onPress: () => void }) {
    const t = useTranslation();
    const { shown } = useOriMoney();
    if (next === null) {
        return null;
    }
    const others = count > 1 ? `+${count - 1}` : "";
    let value: string;
    if (next.kind === "plan") {
        value = planTitle(next, t);
    } else {
        const { draft } = next;
        const name = draft.kind === "entry" ? draft.merchant.trim() : "";
        value = [name, shown(draft.amount, draft.currency)].filter(Boolean).join(" ");
    }
    return (
        <Animated.View className="border-border mx-6 border-t" entering={QUICK_IN}>
            <OriFieldRow
                label={t("voice.answer.unsaved")}
                onPress={onPress}
                value={[value, others].filter(Boolean).join(" ")}
            />
        </Animated.View>
    );
}

export function OriScreenView({
    accountName,
    asksAccount,
    answer,
    categoryName,
    closeDisabled = false,
    entitled,
    examples,
    origin,
    fromName,
    guide,
    inputRef,
    inputText,
    level,
    merchantMark,
    onAttach,
    onClose,
    onCancel,
    question,
    onEditAccount,
    onEditAmount,
    onEditCategory,
    onEditDate,
    onEditDetails,
    onEditFrom,
    onEditMerchant,
    onEditSchedule,
    onEditTo,
    onExample,
    onFixText,
    onInputChange,
    onInputFocus,
    onListenAgain,
    onManual,
    onOpen,
    onOpenAgain,
    onOpenUnsaved,
    onPlan,
    onRetrySame,
    onSave,
    onSeePro,
    onSend,
    onSettings,
    onStartListening,
    onStop,
    onPressPlanRow,
    planBrands,
    overlay,
    partial = "",
    phase,
    photo,
    requestText,
    saving = false,
    shown,
    suggestions,
    toName,
    today,
    unsaved,
    waiting: corrected,
    zone,
}: OriScreenViewProps) {
    const t = useTranslation();
    // The iOS modal card starts below the window, which the keyboard is measured against, and the dock already
    // keeps clear of the home indicator that the keyboard covers.
    const insets = useSafeAreaInsets();
    const largeText = useAccessibilityTextSize();
    const state = oriStateOf(phase);
    const listening = phase.kind === "starting" || phase.kind === "listening";
    // Ori waits in the middle for a request, spoken or written.
    const waiting = listening || phase.kind === "idle";
    const working = phase.kind === "sending" || phase.kind === "thinking";

    let content: ReactNode;
    let actions: ReactNode = null;
    let announcement: string | null = null;

    const work = shown ?? corrected;
    const correcting = shown === null && corrected !== null;

    if (listening) {
        announcement = phase.kind === "listening" ? t("voice.listening.title") : null;
    } else if (working) {
        announcement = t("voice.state.thinking");
    }

    if (work !== null) {
        actions = <WorkActions shown={shown} question={question} onSave={onSave} saving={saving} />;
        content = (
            <Body actions={actions}>
                <View
                    pointerEvents={correcting ? "none" : "auto"}
                    accessibilityElementsHidden={correcting}
                    importantForAccessibility={correcting ? "no-hide-descendants" : "auto"}
                >
                    {work.kind === "plan" ? (
                        <OriPlan brands={planBrands} onPressRow={onPressPlanRow} plan={work} zone={zone} />
                    ) : (
                        <OriDraftCard
                            accountName={accountName}
                            asksAccount={asksAccount}
                            categoryName={categoryName}
                            draft={work.draft}
                            fromName={fromName}
                            marks={suggestions}
                            merchantMark={merchantMark}
                            onEditAccount={onEditAccount}
                            onEditAmount={onEditAmount}
                            onEditCategory={onEditCategory}
                            onEditDate={onEditDate}
                            onEditDetails={onEditDetails}
                            onEditFrom={onEditFrom}
                            onEditMerchant={onEditMerchant}
                            onEditSchedule={onEditSchedule}
                            onEditTo={onEditTo}
                            toName={toName}
                            zone={zone}
                        />
                    )}
                </View>
            </Body>
        );
    } else if (waiting) {
        content = (
            <OriWaiting
                examples={examples}
                onExample={onExample}
                onManual={oriWaits(origin) ? onManual : null}
                onOpen={onOpen}
                today={today}
                inputText={inputText}
                photo={photo}
                zone={zone}
                partial={partial}
                phase={phase.kind}
            />
        );
    } else if (working) {
        content = null;
    } else if (answer === null) {
        const outcome = outcomeOf({
            entitled,
            guide,
            handlers: {
                onAttach,
                onFixText,
                onListenAgain,
                onManual,
                onOpen,
                onOpenAgain,
                onPlan,
                onRetrySame,
                onSeePro,
                onSettings,
            },
            phase,
            photo,
            requestText,
            t,
        });
        if (outcome !== null) {
            announcement = outcome.title ?? outcome.body ?? null;
            actions = (
                <ActionStack
                    link={outcome.link}
                    primary={outcome.primary ?? null}
                    secondary={outcome.secondary ?? null}
                />
            );
            content = (
                <Body actions={actions}>
                    <Animated.View entering={QUICK_IN}>
                        {outcome.guide === undefined ? (
                            <OriNotice body={outcome.body} title={outcome.title}>
                                {outcome.examples ? (
                                    <View className="pt-4">
                                        <OriExamples examples={examples} onPick={onExample} />
                                    </View>
                                ) : null}
                            </OriNotice>
                        ) : (
                            <OriGuide guide={outcome.guide} onExample={onExample} />
                        )}
                    </Animated.View>
                </Body>
            );
        }
    } else {
        content = (
            <Body actions={null}>
                <Animated.View entering={QUICK_IN}>{answer}</Animated.View>
            </Body>
        );
    }

    useOnChange([announcement], ([next]) => {
        if (next !== null) {
            AccessibilityInfo.announceForAccessibility(next);
        }
        return undefined;
    });

    const headerText = waiting && !correcting ? null : (requestText ?? "");
    return (
        <View className="bg-background flex-1">
            <OriStage arrival={arrivalOf(phase)} level={level} state={state}>
                <View>
                    <ModalClose
                        accessibilityLabel={t("voice.close")}
                        disabled={closeDisabled}
                        edge="leading"
                        onPress={onClose}
                    />
                    <ModalTitle>{t("appIcon.ori.label")}</ModalTitle>
                </View>
                {headerText === null ? null : <OriHeader photo={photo} text={headerText} />}
                <KeyboardAvoidingView
                    behavior="padding"
                    className="flex-1"
                    keyboardVerticalOffset={
                        (Platform.OS === "ios" ? insets.top : 0) - dockInset(insets.bottom) + DOCK_GAP
                    }
                >
                    <View className="flex-1">
                        {/* Not in a Pressable: on iOS that takes the drags that start on plain text. */}
                        <View className="flex-1">{content}</View>
                        <UnsavedRow onPress={onOpenUnsaved} unsaved={unsaved} />
                        {largeText ? null : actions}
                        <OriDock
                            disabled={saving}
                            inputRef={inputRef}
                            level={level}
                            listening={phase.kind === "listening"}
                            onAttach={onAttach}
                            onCancel={onCancel}
                            onFinish={onStop}
                            partial={partial}
                            onChangeText={onInputChange}
                            onFocus={onInputFocus}
                            onSend={onSend}
                            onStart={onStartListening}
                            starting={phase.kind === "starting"}
                            text={inputText}
                        />
                    </View>
                </KeyboardAvoidingView>
            </OriStage>
            {overlay}
        </View>
    );
}
