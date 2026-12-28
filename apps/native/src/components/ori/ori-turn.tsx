import AlertCircleIcon from "@hugeicons-pro/core-stroke-rounded/AlertCircleIcon";
import Archive01Icon from "@hugeicons-pro/core-stroke-rounded/Archive01Icon";
import ArrowMoveDownRightIcon from "@hugeicons-pro/core-stroke-rounded/ArrowMoveDownRightIcon";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import ArrowTurnBackwardIcon from "@hugeicons-pro/core-stroke-rounded/ArrowTurnBackwardIcon";
import AudioWave01Icon from "@hugeicons-pro/core-stroke-rounded/AudioWave01Icon";
import CheckListIcon from "@hugeicons-pro/core-stroke-rounded/CheckListIcon";
import CheckmarkCircle02Icon from "@hugeicons-pro/core-stroke-rounded/CheckmarkCircle02Icon";
import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import Globe02Icon from "@hugeicons-pro/core-stroke-rounded/Globe02Icon";
import ScanImageIcon from "@hugeicons-pro/core-stroke-rounded/ScanImageIcon";
import SearchList01Icon from "@hugeicons-pro/core-stroke-rounded/SearchList01Icon";
import SentIcon from "@hugeicons-pro/core-stroke-rounded/SentIcon";
import StopCircleIcon from "@hugeicons-pro/core-stroke-rounded/StopCircleIcon";
import TickDouble02Icon from "@hugeicons-pro/core-stroke-rounded/TickDouble02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Image } from "expo-image";
import type { ComponentProps, ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { OriVoice } from "@/components/voice/ori-voice";
import type { OriState } from "@/components/voice/ori-voice";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { formatTime } from "@/domain/dates";
import { LARGEST_STANDARD_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { fateLines, stageLine } from "./chat-wording";
import type { FateLine } from "./chat-wording";
import { FAILURE_KEY } from "./failure-wording";
import { Arriving } from "./ori-arrival";
import type { OriChoice, OriPhoto, OriReply, OriStage, OriTurn } from "./ori-chat-props";
import { useOriMoney } from "./use-ori-money";

type Icon = ComponentProps<typeof HugeiconsIcon>["icon"];
type Tone = "danger" | "income" | "muted" | "tint";

const ORI_SIZE = 40;
const PHOTO_BOX = { height: 64, width: 52 };

const TONE_CLASS = {
    danger: "text-danger",
    income: "text-income",
    muted: "text-muted",
    tint: "text-tint",
} as const satisfies Record<Tone, string>;

const STAGE_ICON = {
    hearing: AudioWave01Icon,
    lookingUp: Globe02Icon,
    preparing: CheckListIcon,
    readingPhoto: ScanImageIcon,
    readingWords: SearchList01Icon,
    received: TickDouble02Icon,
    sending: SentIcon,
} as const satisfies Record<OriStage["kind"], Icon>;

const FATE_LOOK = {
    deleted: { icon: Delete02Icon, tone: "muted" },
    dropped: { icon: Archive01Icon, tone: "muted" },
    saved: { icon: CheckmarkCircle02Icon, tone: "income" },
    undone: { icon: ArrowTurnBackwardIcon, tone: "muted" },
    waiting: { icon: ArrowMoveDownRightIcon, tone: "muted" },
} as const satisfies Record<FateLine["fate"], { icon: Icon; tone: Tone }>;

function oriStateOf(reply: OriReply): OriState {
    switch (reply.kind) {
        case "working": {
            return "thinking";
        }
        case "failed": {
            return "failed";
        }
        case "stopped": {
            return "idle";
        }
        default: {
            return "settled";
        }
    }
}

function StatusLine({
    icon,
    label,
    strong = false,
    text,
    tone,
}: {
    icon: Icon;
    label?: string;
    strong?: boolean;
    text: string;
    tone: Tone;
}) {
    const colors = useColors();
    const large = useAccessibilityTextSize();
    return (
        <Arriving className="flex-row items-start gap-2 py-0.5" value={text}>
            <View className={large ? "pt-2" : "pt-0.5"}>
                <HugeiconsIcon color={colors[tone]} icon={icon} size={18} strokeWidth={1.8} />
            </View>
            <Text
                accessibilityLabel={label}
                className={cn("text-body shrink", strong ? "font-sans-semibold" : "font-sans-medium", TONE_CLASS[tone])}
            >
                {text}
            </Text>
        </Arriving>
    );
}

/** Choices are rows, so an answer as long as an account name still fits. */
export function OriChoices({ choices }: { choices: readonly OriChoice[] }) {
    const colors = useColors();
    return (
        <View>
            {choices.map(({ label, onPress }, index) => (
                <Pressable
                    accessibilityRole="button"
                    className={cn(
                        "android:min-h-12 min-h-11 flex-row items-center gap-3 py-2.5 active:opacity-60",
                        index > 0 && "border-border border-t"
                    )}
                    key={label}
                    onPress={onPress}
                >
                    <Text className="text-body text-foreground font-sans-semibold flex-1">{label}</Text>
                    <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                </Pressable>
            ))}
        </View>
    );
}

function Photo({ photo }: { photo: OriPhoto }) {
    const { height, width } = photo;
    const scale = Math.min(PHOTO_BOX.height / height, PHOTO_BOX.width / width);
    const size = height > 0 && width > 0 ? { height: height * scale, width: width * scale } : PHOTO_BOX;
    return (
        <Image accessible={false} contentFit="cover" source={{ uri: photo.uri }} style={{ ...size, borderRadius: 8 }} />
    );
}

/** One line, and the words beside it never move: a longer time first takes some of the gap, then shrinks. */
function Clock({ at, zone }: { at: Date; zone: LedgerZone }) {
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const time = formatTime(at, use24Hour, language, zone);
    return (
        <Text
            accessibilityLabel={time}
            adjustsFontSizeToFit
            className={cn("text-muted -mr-2 tabular-nums", use24Hour ? "text-footnote pt-0.5" : "text-eyebrow pt-1")}
            maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
            numberOfLines={1}
        >
            {time.replaceAll(" ", "\u202F")}
        </Text>
    );
}

function LatestStatus({
    correcting,
    onStop,
    reply,
    writes,
}: Pick<TurnProps, "correcting" | "onStop" | "writes"> & {
    reply: Extract<OriReply, { kind: "failed" | "stopped" | "working" }>;
}) {
    const t = useTranslation();
    if (reply.kind === "working") {
        const { stage } = reply;
        return (
            // As tall as the Stop button from the start, so nothing moves when it leaves.
            <View className="android:min-h-12 min-h-11 flex-row items-center gap-3">
                <View className="flex-1">
                    <StatusLine icon={STAGE_ICON[stage.kind]} strong text={stageLine(stage, writes, t)} tone="tint" />
                </View>
                <Pressable
                    accessibilityRole="button"
                    className="android:min-h-12 android:min-w-12 min-h-11 min-w-11 items-end justify-center active:opacity-60"
                    onPress={onStop}
                >
                    <Text className="text-body text-muted font-sans-semibold">{t("chat.stop")}</Text>
                </Pressable>
            </View>
        );
    }
    if (reply.kind === "stopped") {
        return (
            <View className="android:min-h-12 min-h-11 justify-center">
                <StatusLine icon={StopCircleIcon} strong text={t("chat.stopped")} tone="muted" />
            </View>
        );
    }
    const reason = t(FAILURE_KEY[reply.reason]);
    return (
        <View className="android:min-h-12 min-h-11 justify-center">
            <StatusLine
                icon={AlertCircleIcon}
                strong
                text={correcting ? t("chat.failed.correction") : reason}
                tone="danger"
            />
            {correcting ? <Text className="text-footnote text-muted pl-[26px]">{reason}</Text> : null}
        </View>
    );
}

interface TurnProps {
    /** The changes that were there before this message still are. */
    correcting: boolean;
    latest: boolean;
    onStop: () => void;
    turn: OriTurn;
    /** The reply has written to a change. */
    writes: boolean;
    zone: LedgerZone;
}

function Fates({ latest, reply }: { latest: boolean; reply: Extract<OriReply, { kind: "changed" }> }) {
    const t = useTranslation();
    const money = useOriMoney();
    return (
        <View className={cn("justify-center", latest && "android:min-h-12 min-h-11")}>
            {fateLines(reply, money, t).map(({ fate, spoken, text }) => {
                const { icon, tone } = latest && fate === "waiting" ? FATE_LOOK.saved : FATE_LOOK[fate];
                return <StatusLine icon={icon} key={fate} label={spoken} strong={latest} text={text} tone={tone} />;
            })}
        </View>
    );
}

function Unkept() {
    const t = useTranslation();
    return <Text className="text-footnote text-muted py-1">{t("chat.unkept")}</Text>;
}

export function OriTurnRow({ correcting, latest, onStop, turn, writes, zone }: TurnProps) {
    const t = useTranslation();
    const stacked = useAccessibilityTextSize();
    const { at, photo } = turn;
    const unkept = turn.reply.kind === "unkept";
    const reply = turn.reply.kind === "unkept" ? turn.reply.reply : turn.reply;
    const text = turn.text === "" && photo !== null ? t("voice.photo.request") : turn.text;
    let status: ReactNode = null;
    let under: ReactNode = null;
    if (reply.kind === "changed") {
        status = <Fates latest={latest} reply={reply} />;
    } else if (reply.kind === "asked") {
        status = <Text className="text-body text-foreground font-sans-semibold py-2">{reply.prompt}</Text>;
        // An older question was answered by the message after it.
        under = latest ? <OriChoices choices={reply.choices} /> : null;
    } else if (reply.kind === "answered") {
        under = (
            <View className="pt-3">
                {reply.body}
                {latest && reply.actions !== undefined ? <OriChoices choices={reply.actions} /> : null}
            </View>
        );
    } else {
        status = <LatestStatus correcting={correcting} onStop={onStop} reply={reply} writes={writes} />;
    }
    return (
        <View className="px-6 py-3">
            <View className={cn(stacked ? "gap-1" : "flex-row gap-3")}>
                <View className={cn(!stacked && "w-12")}>
                    {latest ? <OriVoice size={ORI_SIZE} state={oriStateOf(reply)} /> : <Clock at={at} zone={zone} />}
                </View>
                <View className={cn(!stacked && "min-w-0 flex-1")}>
                    <View className="flex-row gap-3">
                        {text === "" ? null : (
                            <Text
                                className={cn(
                                    "text-foreground flex-1",
                                    latest ? "text-callout font-sans-semibold" : "text-body font-sans-medium"
                                )}
                            >
                                {text}
                            </Text>
                        )}
                        {photo === null ? null : <Photo photo={photo} />}
                    </View>
                    {status}
                    {unkept && under === null ? <Unkept /> : null}
                </View>
            </View>
            {under}
            {unkept && under !== null ? <Unkept /> : null}
        </View>
    );
}
