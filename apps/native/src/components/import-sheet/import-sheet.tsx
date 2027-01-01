import { BottomSheetModal, BottomSheetScrollView } from "@expo/ui/community/bottom-sheet";
import { router } from "expo-router";
import { useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { canAdvance, IMPORT_STEPS } from "@/domain/import-flow";
import type { ImportFlowState, ImportStep } from "@/domain/import-flow";
import { paywallHref } from "@/domain/paywall-trigger";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useImportReview } from "@/hooks/use-import-review";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { importDraftStore, useImportDraft } from "@/lib/import-draft-store";
import { posthog } from "@/lib/posthog";

import { ResumeNotice } from "./resume-notice";
import { SheetHeader, titleEntering } from "./sheet-header";
import { DoneStep } from "./steps/done-step";
import { FileStep } from "./steps/file-step";
import { ResolveStep } from "./steps/resolve-step";
import type { AiSwitchPage } from "./steps/resolve-step";
import { ReviewStep } from "./steps/review-step";
import { SourceStep } from "./steps/source-step";
import { useChooseImportFile } from "./use-choose-import-file";

const STEP_TITLE = {
    done: "import.titleDone",
    file: "import.titleFile",
    resolve: "import.titleResolve",
    review: "import.titleReview",
    source: "import.titleSource",
} satisfies Record<ImportStep, TranslationKey>;

// The source is picked on the Bring data in screen before the sheet opens, so the file step has nothing behind it.
const STEP_BACK = {
    done: null,
    file: null,
    resolve: "file",
    review: "file",
    source: null,
} satisfies Record<ImportStep, ImportStep | null>;

export function resolveLegalStep(flow: ImportFlowState, step: ImportStep): ImportStep {
    let index = IMPORT_STEPS.indexOf(step);
    while (index > 0) {
        const previous = IMPORT_STEPS[index - 1];
        if (previous === undefined || canAdvance(flow, previous)) {
            break;
        }
        index -= 1;
    }
    return IMPORT_STEPS[index] ?? step;
}

function openPaywall() {
    posthog?.capture("limit_hit", { limit: "import" });
    router.push(paywallHref("import"));
}

/** The grabber, the title row and the space around them, which stay put while a step taller than the sheet scrolls. */
const LARGE_TEXT_CHROME_HEIGHT = 120;

export interface ImportSheetHandle {
    dismiss: () => void;
    present: () => void;
}

interface StepBodyProps {
    onDone: () => void;
    onOpenSettings: (page: AiSwitchPage) => void;
    step: ImportStep;
}

function StepBody({ step, onOpenSettings, onDone }: StepBodyProps) {
    const review = useImportReview();
    const { status, choose } = useChooseImportFile();

    switch (step) {
        case "source": {
            return <SourceStep />;
        }
        case "file": {
            return <FileStep busy={status === "loading"} onChoose={choose} onSeePro={openPaywall} />;
        }
        case "resolve": {
            return <ResolveStep onOpenSettings={onOpenSettings} onSeePro={openPaywall} review={review} />;
        }
        case "review": {
            return <ReviewStep review={review} />;
        }
        case "done": {
            return <DoneStep onDone={onDone} review={review} />;
        }
        default: {
            return null;
        }
    }
}

interface ImportSheetProps {
    /** Opened from a route that is itself a sheet, which goes away with an import that landed or moved on. */
    overSheet?: boolean;
    ref?: Ref<ImportSheetHandle>;
}

export function ImportSheet({ overSheet = false, ref }: ImportSheetProps) {
    const t = useTranslation();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const accessibilityText = useAccessibilityTextSize();
    // Kept as it was on opening: changing the wrapper mid-read would remount the step and allow a second read.
    const [largeText, setLargeText] = useState(accessibilityText);
    const sheetRef = useRef<BottomSheetModal>(null);
    const toSettings = useRef<AiSwitchPage | null>(null);
    const [presented, setPresented] = useState(false);
    // SAFETY: declared in global.css for both schemes, as in `outlayr-mark`.
    const backgroundColor = useCSSVariable("--background") as string;

    const dismiss = () => {
        sheetRef.current?.dismiss();
    };

    useImperativeHandle(ref, () => ({
        dismiss() {
            sheetRef.current?.dismiss();
        },
        present() {
            setLargeText(accessibilityText);
            setPresented(true);
            sheetRef.current?.present();
        },
    }));

    const draft = useImportDraft();
    const step = resolveLegalStep(draft.flow, draft.ui.step);

    // Held in state rather than a ref written during render, a side effect the compiler cannot follow.
    const [previousStep, setPreviousStep] = useState(step);
    const [forward, setForward] = useState(true);
    if (step !== previousStep) {
        setForward(IMPORT_STEPS.indexOf(step) >= IMPORT_STEPS.indexOf(previousStep));
        setPreviousStep(step);
    }

    const onDismiss = () => {
        setPresented(false);
        if (importDraftStore.getSnapshot().flow.commit.phase === "success") {
            importDraftStore.clear();
            if (overSheet) {
                router.back();
            }
            return;
        }
        importDraftStore.commitDismissal();
        const page = toSettings.current;
        if (page !== null) {
            toSettings.current = null;
            router[overSheet ? "replace" : "push"](page);
        }
    };

    // Moves on once this sheet has left: the one under it cannot close while it does.
    const onOpenSettings = (page: AiSwitchPage) => {
        toSettings.current = page;
        dismiss();
    };

    const back = STEP_BACK[step];
    const onBack = back == null ? undefined : () => importDraftStore.setStep(back);

    const body = (
        <>
            {draft.ui.resumed ? <ResumeNotice onStartOver={() => importDraftStore.clear()} /> : null}
            <Animated.View entering={titleEntering(forward)} key={step}>
                <StepBody onDone={dismiss} onOpenSettings={onOpenSettings} step={step} />
            </Animated.View>
        </>
    );

    return (
        <BottomSheetModal
            backgroundStyle={{
                backgroundColor: Platform.OS === "ios" ? `${backgroundColor}FA` : backgroundColor,
            }}
            enableDynamicSizing
            enablePanDownToClose
            onDismiss={onDismiss}
            ref={sheetRef}
        >
            {/* No `flex-1` here or in a step: the sheet measures this content, and iOS then lays text out flat. */}
            <View testID="import-sheet-root">
                {presented ? (
                    <View
                        className="gap-4"
                        ref={(node) => {
                            if (node !== null) {
                                sheetRef.current?.snapToIndex(0);
                            }
                        }}
                    >
                        <SheetHeader forward={forward} onBack={onBack} onClose={dismiss} title={t(STEP_TITLE[step])} />

                        {largeText ? (
                            <BottomSheetScrollView
                                contentContainerStyle={{ gap: 16 }}
                                key={step}
                                nestedScrollEnabled
                                style={{
                                    flexGrow: 0,
                                    maxHeight: height - insets.top - insets.bottom - LARGE_TEXT_CHROME_HEIGHT,
                                }}
                            >
                                {body}
                            </BottomSheetScrollView>
                        ) : (
                            body
                        )}
                    </View>
                ) : null}
            </View>
        </BottomSheetModal>
    );
}
