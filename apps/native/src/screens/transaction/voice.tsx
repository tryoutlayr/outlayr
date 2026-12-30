import { useNavigation, useRouter } from "expo-router";
import { Shimmer } from "panelui-native/components/shimmer";
import type React from "react";
import { Pressable, Text, View } from "react-native";
import Animated, {
    FadeIn,
    FadeOut,
    useAnimatedStyle,
    useDerivedValue,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withSpring,
    withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AiConsentGate } from "@/components/ai-consent";
import { ModalClose } from "@/components/modal-close";
import { FAILURE_KEY } from "@/components/ori/failure-wording";
import { OriChatToolbar } from "@/components/ori/ori-chat-toolbar";
import { OriVoice } from "@/components/voice/ori-voice";
import type { OriState } from "@/components/voice/ori-voice";
import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";
import type { AuthGate } from "@/domain/auth-gate";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useAiGate } from "@/hooks/use-ai-gate";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useWhen } from "@/lib/lifecycle";
import { useOpenOriChat } from "@/screens/ori-chats/open-chat";
import { SPRING } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { OriVoiceScreen } from "./ori-screen";
import { useHandoffHaptics } from "./use-handoff-haptics";
import { useVoiceRecorder } from "./use-voice-recorder";

const ORI_SIZE = 150;
const ORI_PRESS_SCALE = 0.96;

function oriStateOf(phase: VoicePhase): OriState {
    switch (phase.kind) {
        case "listening": {
            return "listening";
        }
        case "sending":
        case "thinking": {
            return "thinking";
        }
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

function VoiceShell({
    bottom,
    children,
    closeDisabled = false,
    contentClassName = "flex-1 items-center justify-center gap-6 px-6",
    onClose,
    overlay,
}: {
    bottom: React.ReactNode;
    children: React.ReactNode;
    /** Leaving under a save would land its callbacks on the wrong route. */
    closeDisabled?: boolean;
    contentClassName?: string;
    /** Null under a native bar, which has its own. */
    onClose: (() => void) | null;
    overlay?: React.ReactNode;
}) {
    const t = useTranslation();
    const insets = useSafeAreaInsets();
    return (
        <View className="bg-background flex-1">
            {onClose === null ? null : (
                <ModalClose accessibilityLabel={t("voice.close")} disabled={closeDisabled} onPress={onClose} />
            )}
            <View className={contentClassName}>{children}</View>
            <View className="gap-2 px-5" style={{ paddingBottom: Math.max(insets.bottom, 20) }}>
                {bottom}
            </View>
            {overlay}
        </View>
    );
}

function OriControl({
    delayMs,
    label,
    level,
    onPress,
    size,
    state,
}: {
    delayMs: number;
    /** Absent once settled: she is decoration there, and the buttons below carry the actions. */
    label?: string;
    level: SharedValue<number>;
    onPress?: () => void;
    size: number;
    state: OriState;
}) {
    const reducedMotion = useReducedMotion();
    const pressed = useSharedValue(1);
    const frame = useDerivedValue(() =>
        reducedMotion ? withTiming(size, { duration: 160 }) : withDelay(delayMs, withSpring(size, SPRING.settle))
    );
    const box = useAnimatedStyle(() => ({ height: frame.get(), width: frame.get() }));
    const canvas = useAnimatedStyle(() => ({
        transform: [{ scale: (frame.get() / ORI_SIZE) * pressed.get() }],
    }));

    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole={label === undefined ? undefined : "button"}
            accessible={label !== undefined}
            disabled={onPress === undefined}
            onPress={onPress}
            onPressIn={() => pressed.set(withSpring(reducedMotion ? 1 : ORI_PRESS_SCALE, SPRING.press))}
            onPressOut={() => pressed.set(withSpring(1, SPRING.press))}
        >
            <Animated.View className="items-center justify-center" style={box}>
                <Animated.View style={canvas}>
                    <OriVoice level={level} size={ORI_SIZE} state={state} />
                </Animated.View>
            </Animated.View>
        </Pressable>
    );
}

const STATUS_SWEEP_MS = 1800;

function StatusLine({ children, waiting = false }: { children: string; waiting?: boolean }) {
    const colors = useColors();
    return (
        <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(160)} key={children}>
            {waiting ? (
                <Shimmer
                    as="text"
                    baseColor={colors.muted}
                    duration={STATUS_SWEEP_MS}
                    shimmerColor={colors.foreground}
                    textClassName="font-sans-medium text-center text-lg"
                >
                    {children}
                </Shimmer>
            ) : (
                <Text className="font-sans-medium text-muted text-center text-lg">{children}</Text>
            )}
        </Animated.View>
    );
}

const CAPTION_MAX_CHARS = 140;

function LiveCaption({ caret, text }: { caret: boolean; text: string }) {
    const tail = text.trim().slice(-CAPTION_MAX_CHARS);
    const cut = tail.lastIndexOf(" ") + 1;
    return (
        <Text className="text-muted font-sans-medium text-lg" numberOfLines={3}>
            {tail.slice(0, cut)}
            <Text className="text-foreground font-sans-semibold">{tail.slice(cut)}</Text>
            {caret ? <Text className="text-tint font-sans-semibold">|</Text> : null}
        </Text>
    );
}

const VOICE_GATE_STATUS = {
    restoring: "voice.state.starting",
    "signed-out": "voice.failed.unauthenticated",
    unconfigured: "voice.failed.notConfigured",
} as const satisfies Record<Exclude<AuthGate, "signed-in">, TranslationKey>;

function VoiceGateScreen({ bar, gate }: { bar: boolean; gate: Exclude<AuthGate, "signed-in"> }) {
    const router = useRouter();
    const t = useTranslation();
    const status = t(VOICE_GATE_STATUS[gate]);
    return (
        <VoiceShell bottom={null} onClose={bar ? null : () => router.back()}>
            <OriVoice size={ORI_SIZE} state={gate === "restoring" ? "idle" : "failed"} />
            <StatusLine waiting={gate === "restoring"}>{status}</StatusLine>
        </VoiceShell>
    );
}

function statusOf(phase: VoicePhase, t: TranslateFn): string | null {
    switch (phase.kind) {
        case "starting": {
            return t("voice.state.starting");
        }
        case "listening": {
            return t("voice.state.listening");
        }
        case "sending":
        case "thinking": {
            return t("voice.state.thinking");
        }
        case "failed": {
            return t(FAILURE_KEY[phase.reason]);
        }
        default: {
            return null;
        }
    }
}

interface OnboardingVoiceProps {
    onEntry: (entry: ResolvedVoiceEntry) => void;
}

function OnboardingRecorder({ onEntry }: OnboardingVoiceProps) {
    const router = useRouter();
    const navigation = useNavigation();
    const t = useTranslation();
    const { proposal, recording } = useVoiceRecorder(useDatabase(), { onboarding: true });
    const { cancel, finish, level, partial, phase } = recording;
    useHandoffHaptics(phase.kind);
    const close = () => {
        cancel();
        router.back();
    };
    const wordless = ["answered", "failed", "missed", "planned"].includes(phase.kind);
    useWhen(wordless || proposal !== null, () => {
        if (!navigation.isFocused()) {
            return;
        }
        if (proposal?.kind === "entry" && !proposal.income) {
            onEntry(proposal);
        } else {
            close();
        }
    });
    const status = statusOf(phase, t);
    return (
        <VoiceShell bottom={null} onClose={close}>
            <OriControl
                delayMs={0}
                label={t("voice.mic.finish")}
                level={level}
                onPress={phase.kind === "listening" ? finish : undefined}
                size={ORI_SIZE}
                state={oriStateOf(phase)}
            />
            {status ? <StatusLine>{status}</StatusLine> : null}
            {partial ? <LiveCaption caret={phase.kind === "listening"} text={partial} /> : null}
        </VoiceShell>
    );
}

/** The recorder and thread need a cloud session, an account's or a Pro guest's; consent comes first. */
export function VoiceGate({ bar = false, children }: { bar?: boolean; children: React.ReactNode }) {
    const open = useOpenOriChat();
    const router = useRouter();
    const gate = useAiGate();
    const consent = useAiConsent(useDatabase());
    // A saved chat can be read without it, and asks before anything in it is sent.
    const reads = bar && open.kind === "chat";
    if (gate === "signed-in" && (consent === "allowed" || reads)) {
        return children;
    }
    return (
        <>
            {bar ? <OriChatToolbar onClose={() => router.back()} /> : null}
            {gate === "signed-in" ? <AiConsentGate ask="voice" /> : <VoiceGateScreen bar={bar} gate={gate} />}
        </>
    );
}

export function VoiceEntryScreen({ onEntry }: Partial<OnboardingVoiceProps>) {
    return onEntry ? (
        <VoiceGate>
            <OnboardingRecorder onEntry={onEntry} />
        </VoiceGate>
    ) : (
        <VoiceGate bar>
            <OriVoiceScreen />
        </VoiceGate>
    );
}
