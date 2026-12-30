import CheckmarkCircle02Icon from "@hugeicons-pro/core-stroke-rounded/CheckmarkCircle02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { FadeOut } from "react-native-reanimated";

import { ActionMenu } from "@/components/action-menu";
import { ROW_TYPE } from "@/components/row-type";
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

export function ChatRow({ chat, deletion, offline, onDelete, onOpen, open, zone }: ChatRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const colors = useColors();
    const surface = useSheetSurface();
    const largeText = useAccessibilityTextSize();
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

    const openMark = open ? (
        <View className="flex-row items-center gap-1">
            <HugeiconsIcon color={colors.tint} icon={CheckmarkCircle02Icon} size={16} strokeWidth={2} />
            <Text className="text-tint text-subtitle font-sans-semibold">{t("oriChats.open")}</Text>
        </View>
    ) : null;
    const timeText = <Text className="text-muted text-subtitle tabular-nums">{time}</Text>;

    const renderRightActions = () => (
        // Hidden from screen readers, which would meet it before every row; the row carries the same action.
        <Pressable
            accessibilityElementsHidden
            className="bg-danger-fill my-1 ml-3 items-center justify-center rounded-xl px-6"
            importantForAccessibility="no-hide-descendants"
            onPress={() => {
                swipe.current?.close();
                onDelete();
            }}
        >
            <Text className="font-sans-semibold text-subtitle text-white">{t("common.delete")}</Text>
        </Pressable>
    );

    return (
        <Animated.View exiting={FadeOut.duration(160)}>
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
                        className="border-border border-b py-3.5 active:opacity-60"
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
                        style={{ backgroundColor: surface }}
                    >
                        <View className="flex-row items-center gap-3">
                            <View className="flex-1 gap-0.5">
                                <View className={cn(largeText ? "gap-0.5" : "flex-row items-center gap-2")}>
                                    <Text
                                        className={cn(ROW_TYPE.name, "text-foreground shrink")}
                                        numberOfLines={largeText ? 2 : 1}
                                    >
                                        {title}
                                    </Text>
                                    {openMark}
                                </View>
                                <Text className={cn("text-subtitle", problem === null ? "text-muted" : "text-danger")}>
                                    {line}
                                </Text>
                                {largeText ? timeText : null}
                            </View>
                            {largeText ? null : timeText}
                        </View>
                    </Pressable>
                </ActionMenu>
            </ReanimatedSwipeable>
        </Animated.View>
    );
}
