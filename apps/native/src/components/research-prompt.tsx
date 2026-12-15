import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { Pressable, useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { AppSymbol } from "@/components/app-symbol";
import { Text } from "@/components/text";
import { useSheetInsets } from "@/components/use-sheet-insets";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

type SurveyKind = "entry" | "automatic";
type ResearchKey = Extract<TranslationKey, `research.${string}`>;

const OPTIONS = {
    entry: [
        "research.entry.option.start",
        "research.entry.option.amount",
        "research.entry.option.account",
        "research.entry.option.category",
        "research.entry.option.required",
        "research.entry.option.somethingElse",
        "research.entry.option.nothingHard",
    ],
    automatic: [
        "research.automatic.option.review",
        "research.automatic.option.source",
        "research.automatic.option.duplicates",
        "research.automatic.option.undo",
        "research.automatic.option.prePrivacy",
        "research.automatic.option.alreadyTrust",
        "research.automatic.option.preferManual",
    ],
} as const satisfies Record<SurveyKind, readonly ResearchKey[]>;

const HEADLINES = {
    automatic: "research.automatic.headline",
    entry: "research.entry.headline",
} as const satisfies Record<SurveyKind, ResearchKey>;

const QUESTIONS = {
    automatic: "research.automatic.question",
    entry: "research.entry.question",
} as const satisfies Record<SurveyKind, ResearchKey>;

// The sheet body yields to the pinned question and skip action on short screens.
const LIST_MAX_SCREEN_SHARE = 0.62;

interface ShortcutProps {
    kind: "shortcut";
    onAdd: () => void;
    onClose: () => void;
}

interface SurveyProps {
    kind: SurveyKind;
    onAnswer: (index: number) => void;
    onClose: () => void;
    onOpen: () => void;
    open: boolean;
}

export type ResearchPromptProps = ShortcutProps | SurveyProps;

function DismissButton({ label, onPress }: { label: string; onPress: () => void }) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            className="size-11 items-center justify-center active:opacity-60"
            onPress={onPress}
        >
            <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}

function ShortcutPrompt({ onAdd, onClose }: Omit<ShortcutProps, "kind">) {
    const t = useTranslation();
    const colors = useColors();
    const add = t("research.shortcut.add");
    return (
        <View className="flex-row items-center">
            <Pressable
                accessibilityLabel={add}
                accessibilityRole="button"
                className="min-h-11 flex-1 flex-row items-center gap-3 active:opacity-60"
                onPress={onAdd}
            >
                <View className="w-9 items-center">
                    <HugeiconsIcon color={colors.tint} icon={PlusSignIcon} size={18} strokeWidth={2.2} />
                </View>
                <Text className="text-body text-foreground font-sans-medium flex-1">{add}</Text>
            </Pressable>
            <DismissButton label={t("research.dismiss")} onPress={onClose} />
        </View>
    );
}

function SurveyPrompt({ kind, onAnswer, onClose, onOpen, open }: SurveyProps) {
    const t = useTranslation();
    const colors = useColors();
    const sheetInsets = useSheetInsets();
    const { height: screenHeight } = useWindowDimensions();
    const headline = t(HEADLINES[kind]);
    const question = t(QUESTIONS[kind]);
    const cta = t("research.cta");
    const dismiss = t("research.dismiss");
    const skip = t("research.skip");
    const options = OPTIONS[kind];

    return (
        <>
            <View className="border-border border-y">
                <View className="min-h-11 flex-row items-center gap-3">
                    <Text
                        accessibilityRole="header"
                        className="text-foreground font-sans-semibold text-subtitle flex-1"
                    >
                        {headline}
                    </Text>
                    <DismissButton label={dismiss} onPress={onClose} />
                </View>
                <Pressable
                    accessibilityLabel={cta}
                    accessibilityRole="button"
                    className="border-border min-h-11 flex-row items-center gap-1 border-t active:opacity-60"
                    onPress={onOpen}
                >
                    <Text className="text-tint text-subtitle font-sans-semibold flex-1">{cta}</Text>
                    <HugeiconsIcon color={colors.tint} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                </Pressable>
            </View>
            <BottomSheet
                native
                nativeBackground={colors.background}
                onOpenChange={(next) => {
                    if (!next && open) {
                        onClose();
                    }
                }}
                open={open}
            >
                <SafeAreaInsetsContext.Provider value={sheetInsets}>
                    <BottomSheet.Content size="auto">
                        <View className="pb-2">
                            <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                                {question}
                            </Text>
                        </View>
                        <BottomSheet.Body style={{ maxHeight: screenHeight * LIST_MAX_SCREEN_SHARE }}>
                            <View accessibilityRole="radiogroup" className="border-border border-t">
                                {options.map((key, index) => {
                                    const label = t(key);
                                    return (
                                        <Pressable
                                            accessibilityLabel={label}
                                            accessibilityRole="radio"
                                            accessibilityState={{ checked: false }}
                                            className="border-border min-h-12 flex-row items-center gap-3 border-b py-3 active:opacity-60"
                                            key={key}
                                            onPress={() => onAnswer(index)}
                                        >
                                            <AppSymbol name="circle" size={21} tintColor={colors.muted} />
                                            <Text className="text-foreground text-body flex-1">{label}</Text>
                                        </Pressable>
                                    );
                                })}
                            </View>
                        </BottomSheet.Body>
                        <Pressable
                            accessibilityLabel={skip}
                            accessibilityRole="button"
                            className="min-h-11 items-center justify-center active:opacity-60"
                            onPress={onClose}
                        >
                            <Text className="text-muted text-subtitle font-sans-semibold">{skip}</Text>
                        </Pressable>
                    </BottomSheet.Content>
                </SafeAreaInsetsContext.Provider>
            </BottomSheet>
        </>
    );
}

export function ResearchPrompt(props: ResearchPromptProps) {
    if (props.kind === "shortcut") {
        return <ShortcutPrompt onAdd={props.onAdd} onClose={props.onClose} />;
    }
    return <SurveyPrompt {...props} />;
}
