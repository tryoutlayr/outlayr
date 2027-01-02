import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import CheckmarkCircle02Icon from "@hugeicons-pro/core-stroke-rounded/CheckmarkCircle02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { ActionMenu } from "@/components/action-menu";
import { ROW_LEAVES, rowsClose } from "@/components/list/card-motion";
import { useInCard } from "@/components/list/card-rows";
import { RowShell } from "@/components/list/row-shell";
import { ROW_TYPE } from "@/components/row-type";
import { IconTile } from "@/components/settings/icon-tile";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { formatTime } from "@/domain/dates";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import type { OriChat } from "@/hooks/use-ori-chats";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { swipeActivation } from "@/lib/swipe-activation";
import { useColors } from "@/theme/use-colors";

export type ChatDeletion = "deleting" | "refused";

const DELETE_ACTION = "delete";

function outcomeOf({ saved, waiting }: OriChat, t: TranslateFn): string {
    if (waiting > 0) {
        return t("oriChats.waiting", { count: waiting });
    }
    return saved > 0 ? t("oriChats.saved", { count: saved }) : t("oriChats.noChanges");
}

interface ChatRowProps {
    chat: OriChat;
    deletion: ChatDeletion | undefined;
    offline: boolean;
    onDelete: () => void;
    onOpen: () => void;
    open: boolean;
    zone: LedgerZone;
}

/** In a `SettingsCard` it is a row of that card; in the sheet over the chat it is ruled. */
export function ChatRow({ chat, deletion, offline, onDelete, onOpen, open, zone }: ChatRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const sheetSurface = useSheetSurface();
    const inCard = useInCard();
    const swipe = useRef<SwipeableMethods>(null);
    const swiped = useRef(false);
    const deleting = deletion === "deleting";
    const slow = useLongWait(deleting);

    const unnamed = chat.about === "installments" ? t("accounts.installments.title") : t("oriChats.untitled");
    const title = chat.title ?? unnamed;
    const time = formatTime(new Date(chat.lastActiveAt), use24Hour, language, zone);
    let problem: string | null = null;
    if (deletion !== undefined && offline) {
        problem = t("oriChats.deleteOffline");
    } else if (deletion === "refused") {
        problem = t("oriChats.deleteFailed");
    }
    const line = problem ?? (slow ? t("oriChats.deleting") : outcomeOf(chat, t));

    const renderRightActions = (progress: SharedValue<number>) => (
        <SwipedDelete
            onPress={() => {
                swipe.current?.close();
                onDelete();
            }}
            progress={progress}
        />
    );

    return (
        // The swipe reaches the card's edges, past its inset. The sheet's list moves its own rows.
        <Animated.View
            className={inCard ? "-mx-3" : undefined}
            exiting={ROW_LEAVES}
            layout={inCard ? rowsClose : undefined}
        >
            <ReanimatedSwipeable
                {...swipeActivation}
                enabled={!deleting}
                friction={2}
                onSwipeableClose={() => {
                    swiped.current = false;
                }}
                onSwipeableOpenStartDrag={() => {
                    swiped.current = true;
                }}
                overshootRight={false}
                ref={swipe}
                renderRightActions={renderRightActions}
                rightThreshold={40}
            >
                <ActionMenu
                    items={
                        deleting
                            ? []
                            : [
                                  {
                                      destructive: true,
                                      icon: "trash",
                                      id: DELETE_ACTION,
                                      label: t("common.delete"),
                                      onPress: onDelete,
                                  },
                              ]
                    }
                    owner={chat.threadId}
                >
                    <Pressable
                        accessibilityActions={
                            deleting ? undefined : [{ label: t("common.delete"), name: DELETE_ACTION }]
                        }
                        accessibilityHint={t("oriChats.actionsHint")}
                        accessibilityLabel={[title, line, time].join(", ")}
                        accessibilityRole="button"
                        accessibilityState={{ busy: deleting, disabled: deleting, selected: open }}
                        // The menu snapshots this row into its preview, so the row carries its own ground.
                        className={inCard ? "bg-settings-card px-3" : "border-border border-b py-3.5"}
                        disabled={deleting}
                        onAccessibilityAction={({ nativeEvent }) => {
                            if (nativeEvent.actionName === DELETE_ACTION) {
                                onDelete();
                            }
                        }}
                        onPress={() => {
                            // The press can outlive the swipe's pan inside a sheet.
                            if (!swiped.current) {
                                onOpen();
                            }
                        }}
                        style={inCard ? undefined : { backgroundColor: sheetSurface }}
                    >
                        {({ pressed }) => (
                            // Only the words dim: a see-through row would show Delete behind it during a swipe.
                            <View className={pressed ? "opacity-60" : undefined}>
                                <Face line={line} open={open} problem={problem !== null} time={time} title={title} />
                            </View>
                        )}
                    </Pressable>
                </ActionMenu>
            </ReanimatedSwipeable>
        </Animated.View>
    );
}

function SwipedDelete({ onPress, progress }: { onPress: () => void; progress: SharedValue<number> }) {
    const t = useTranslation();
    const inCard = useInCard();
    // The menu lifts the row with round corners, and a closed row's button would show behind them.
    const shown = useAnimatedStyle(() => ({ opacity: progress.get() > 0 ? 1 : 0 }));
    return (
        // Hidden from screen readers, which would meet it before every row; the row carries the same action.
        <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={shown}>
            <Pressable
                className={cn(
                    "flex-1 items-center justify-center px-6",
                    inCard ? "bg-danger" : "bg-danger-fill my-1 ml-3 rounded-xl"
                )}
                onPress={onPress}
            >
                <Text className={cn("font-sans-semibold text-subtitle", inCard ? "text-background" : "text-white")}>
                    {t("common.delete")}
                </Text>
            </Pressable>
        </Animated.View>
    );
}

interface FaceProps {
    line: string;
    open: boolean;
    /** `line` says what went wrong. */
    problem: boolean;
    time: string;
    title: string;
}

function OpenMark() {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="flex-row items-center gap-1">
            <HugeiconsIcon color={colors.tint} icon={CheckmarkCircle02Icon} size={16} strokeWidth={2} />
            <Text className="text-tint text-subtitle font-sans-semibold">{t("oriChats.open")}</Text>
        </View>
    );
}

function Face(props: FaceProps) {
    return useInCard() ? <CardFace {...props} /> : <RuledFace {...props} />;
}

function CardFace({ line, open, problem, time, title }: FaceProps) {
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const when = <Text className="text-caption text-muted tabular-nums">{time}</Text>;
    return (
        <RowShell
            attention={problem}
            below={
                largeText ? (
                    <View className="gap-1">
                        {when}
                        {open ? <OpenMark /> : null}
                    </View>
                ) : undefined
            }
            detail={line}
            leading={<IconTile icon="BubbleChat" tint="green" />}
            title={title}
        >
            {largeText ? null : (
                <View className="items-end">
                    {open ? <OpenMark /> : null}
                    {when}
                </View>
            )}
            <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </RowShell>
    );
}

function RuledFace({ line, open, problem, time, title }: FaceProps) {
    const largeText = useAccessibilityTextSize();
    const when = <Text className="text-muted text-subtitle tabular-nums">{time}</Text>;
    return (
        <View className="flex-row items-center gap-3">
            <View className="flex-1 gap-0.5">
                <View className={cn(largeText ? "gap-0.5" : "flex-row items-center gap-2")}>
                    <Text className={cn(ROW_TYPE.name, "text-foreground shrink")} numberOfLines={largeText ? 2 : 1}>
                        {title}
                    </Text>
                    {open ? <OpenMark /> : null}
                </View>
                <Text className={cn("text-subtitle", problem ? "text-danger" : "text-muted")}>{line}</Text>
                {largeText ? when : null}
            </View>
            {largeText ? null : when}
        </View>
    );
}
