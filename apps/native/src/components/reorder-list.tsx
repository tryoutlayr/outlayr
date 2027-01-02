import DragDropVerticalIcon from "@hugeicons-pro/core-stroke-rounded/DragDropVerticalIcon";
import Menu01Icon from "@hugeicons-pro/core-stroke-rounded/Menu01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import { useState } from "react";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import type { AccessibilityActionEvent, LayoutChangeEvent } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useInCard } from "@/components/list/card-rows";
import { cn } from "@/components/tw";
import type { Database } from "@/db/client";
import { moveItem, slotAt } from "@/domain/reorder";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import type { AtomCommand } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

const ROW_MIN_HEIGHT = 56;
const CARD_ROW_MIN_HEIGHT = 48;
const SETTLE_MS = 180;
const CARD_GAP = Platform.OS === "android" ? "gap-3" : "gap-2.5";
const CARD_LINE = Platform.OS === "android" ? "border-m3-outline-variant" : "border-separator";
const LIFTED =
    Platform.OS === "android"
        ? { elevation: 3 }
        : {
              shadowColor: "#000000",
              shadowOffset: { height: 4, width: 0 },
              shadowOpacity: 0.18,
              shadowRadius: 10,
          };

interface ReorderListProps<T> {
    db: Database;
    items: readonly T[];
    keyOf: (item: T) => string;
    labelOf: (item: T) => string;
    /** Run once per drop or move action; a failure puts the rows back in the saved order. */
    reorder: AtomCommand<{ db: Database; orderedIds: string[] }, unknown, unknown>;
    /** Keep it to one line: every row takes the first row's height. */
    renderItem: (item: T) => ReactNode;
    /** In a card, the tile outside the text line, so the line starts at the text. */
    renderLeading?: (item: T) => ReactNode;
}

interface DragState {
    active: SharedValue<string | null>;
    origin: SharedValue<number>;
    order: SharedValue<string[]>;
    picked: SharedValue<string[]>;
    travel: SharedValue<number>;
}

// For Android, where `@expo/ui` has no Compose `onMove`. Rows are placed by the shared `order`, not React's, so a
// drop reshuffles them on the UI thread and the write that follows re-renders them in the slots they hold.
export function ReorderList<T>({ db, items, keyOf, labelOf, reorder, renderItem, renderLeading }: ReorderListProps<T>) {
    const keys = items.map(keyOf);
    const inCard = useInCard();
    const minHeight = inCard ? CARD_ROW_MIN_HEIGHT : ROW_MIN_HEIGHT;
    const [rowHeight, setRowHeight] = useState(minHeight);
    const drag: DragState = {
        active: useSharedValue<string | null>(null),
        origin: useSharedValue(0),
        order: useSharedValue(keys),
        picked: useSharedValue(keys),
        travel: useSharedValue(0),
    };
    const { order } = drag;
    const signature = keys.join("\n");

    useAnimatedReaction(
        () => signature,
        (saved) => {
            order.set(saved.length === 0 ? [] : saved.split("\n"));
        }
    );

    // The saved order never changed, so the reaction above won't put the rows back on its own.
    const save = useAtomAction(
        reorder,
        {
            onFailure: (cause) => {
                order.set(keys);
                console.error("Failed to save the new order", Cause.squash(cause));
            },
        },
        SILENT
    );
    const commit = (next: string[]) => {
        order.set(next);
        save({ db, orderedIds: next });
    };

    const measure = (event: LayoutChangeEvent) => {
        const next = Math.max(minHeight, event.nativeEvent.layout.height);
        if (next !== rowHeight) {
            setRowHeight(next);
        }
    };

    return (
        <View style={{ height: rowHeight * items.length }}>
            {items.map((item, index) => {
                const key = keys[index];
                return key === undefined ? null : (
                    <ReorderRow
                        commit={commit}
                        count={items.length}
                        drag={drag}
                        id={key}
                        index={index}
                        key={key}
                        keys={keys}
                        label={labelOf(item)}
                        leading={renderLeading ? renderLeading(item) : undefined}
                        onLayout={index === 0 ? measure : undefined}
                        rowHeight={rowHeight}
                    >
                        {renderItem(item)}
                    </ReorderRow>
                );
            })}
        </View>
    );
}

interface ReorderRowProps {
    children: ReactNode;
    commit: (keys: string[]) => void;
    count: number;
    drag: DragState;
    id: string;
    index: number;
    keys: readonly string[];
    label: string;
    leading?: ReactNode;
    onLayout?: (event: LayoutChangeEvent) => void;
    rowHeight: number;
}

function ReorderRow({
    children,
    commit,
    count,
    drag,
    id,
    index,
    keys,
    label,
    leading,
    onLayout,
    rowHeight,
}: ReorderRowProps) {
    const t = useTranslation();
    const haptic = useHaptics();
    const m3 = useMaterialColors();
    const colors = useColors();
    const inCard = useInCard();
    const cardIos = inCard && Platform.OS === "ios";
    const [lifted, setLifted] = useState(false);
    const { active, origin, order, picked, travel } = drag;
    const top = useSharedValue(index * rowHeight);

    useAnimatedReaction(
        () => {
            const slot = order.get().indexOf(id);
            return (slot === -1 ? index : slot) * rowHeight;
        },
        (next, previous) => {
            if (active.get() === id) {
                return;
            }
            top.set(previous === null ? next : withTiming(next, { duration: SETTLE_MS }));
        }
    );

    const pan = usePanGesture({
        minDistance: 0,
        onActivate: () => {
            "worklet";
            active.set(id);
            origin.set(top.get());
            picked.set(order.get());
            travel.set(0);
            scheduleOnRN(setLifted, true);
            scheduleOnRN(haptic, "light");
        },
        onUpdate: (event) => {
            "worklet";
            if (active.get() !== id) {
                return;
            }
            travel.set(event.translationY);
            const current = order.get();
            const from = current.indexOf(id);
            const to = slotAt(origin.get() + event.translationY, rowHeight, count);
            if (from !== -1 && to !== from) {
                order.set(moveItem(current, from, to));
                scheduleOnRN(haptic, "selection");
            }
        },
        onFinalize: () => {
            "worklet";
            if (active.get() !== id) {
                return;
            }
            const settled = order.get();
            top.set(origin.get() + travel.get());
            top.set(withTiming(settled.indexOf(id) * rowHeight, { duration: SETTLE_MS }));
            active.set(null);
            scheduleOnRN(setLifted, false);
            if (settled.join("\n") !== picked.get().join("\n")) {
                scheduleOnRN(commit, settled);
            }
        },
    });

    const placed = useAnimatedStyle(() => {
        const dragging = active.get() === id;
        return {
            transform: [{ translateY: dragging ? origin.get() + travel.get() : top.get() }],
            zIndex: dragging ? 1 : 0,
        };
    });

    const actions = [
        ...(index > 0 ? [{ label: t("common.moveUp"), name: "moveUp" }] : []),
        ...(index < count - 1 ? [{ label: t("common.moveDown"), name: "moveDown" }] : []),
    ];

    const onAccessibilityAction = ({ nativeEvent }: AccessibilityActionEvent) => {
        const step = nativeEvent.actionName === "moveUp" ? -1 : 1;
        commit(moveItem(keys, index, index + step));
    };

    const ruledGround = lifted ? "bg-m3-surface-container-high" : "bg-m3-surface";
    const handle = (
        <GestureDetector gesture={pan}>
            <View
                className={
                    inCard ? "-my-1.5 h-12 w-12 items-center justify-center" : "h-14 w-14 items-center justify-center"
                }
                hitSlop={4}
            >
                <HugeiconsIcon
                    color={cardIos ? colors.muted : m3.onSurfaceVariant}
                    icon={cardIos ? Menu01Icon : DragDropVerticalIcon}
                    size={cardIos ? 20 : 24}
                />
            </View>
        </GestureDetector>
    );

    return (
        <Animated.View
            accessibilityActions={actions}
            accessibilityLabel={label}
            accessible
            className={inCard ? "bg-settings-card" : ruledGround}
            onAccessibilityAction={onAccessibilityAction}
            onLayout={onLayout}
            style={[
                {
                    left: 0,
                    minHeight: inCard ? CARD_ROW_MIN_HEIGHT : ROW_MIN_HEIGHT,
                    position: "absolute",
                    right: 0,
                    top: 0,
                },
                lifted ? LIFTED : null,
                placed,
            ]}
        >
            {inCard ? (
                <View className={cn("flex-row items-center", CARD_GAP)}>
                    {leading}
                    <View className={cn("min-h-12 flex-1 flex-row items-center border-t py-1.5", CARD_GAP, CARD_LINE)}>
                        <View className="flex-1">{children}</View>
                        {handle}
                    </View>
                </View>
            ) : (
                <View className="border-m3-outline-variant flex-1 flex-row items-center border-b pl-4">
                    <View className="flex-1">{children}</View>
                    {handle}
                </View>
            )}
        </Animated.View>
    );
}
