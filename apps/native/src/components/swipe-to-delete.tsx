import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useFocusEffect } from "expo-router";
import { useRef } from "react";
import type { ReactNode } from "react";
import { Pressable } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";

import { useInCard } from "@/components/list/card-rows";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { swipeActivation } from "@/lib/swipe-activation";
import { useMaterialColors } from "@/theme/use-material-colors";

// One row open at a time, as a native list keeps it.
let openRow: SwipeableMethods | null = null;

function closeOpenRow() {
    openRow?.close();
    openRow = null;
}

// The swipe closes before `onDelete` runs, so a row that comes back from an undo is not left open.
export function SwipeToDelete({ children, onDelete }: { children: ReactNode; onDelete: () => void }) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const inCard = useInCard();
    const swipe = useRef<SwipeableMethods>(null);

    useFocusEffect(() => closeOpenRow);

    const remove = () => {
        closeOpenRow();
        onDelete();
    };

    const renderRightActions = () =>
        inCard ? (
            // Hidden from screen readers, which would meet it before every row; the row's menu carries the action.
            <Pressable
                accessibilityElementsHidden
                className="bg-danger-fill my-1 ml-3 items-center justify-center rounded-xl px-6"
                importantForAccessibility="no-hide-descendants"
                onPress={remove}
            >
                <Text className="font-sans-semibold text-subtitle text-white">{t("common.delete")}</Text>
            </Pressable>
        ) : (
            <Pressable
                accessibilityLabel={t("common.delete")}
                accessibilityRole="button"
                className="bg-m3-error flex-row items-center justify-center gap-2 px-6"
                onPress={remove}
            >
                <HugeiconsIcon color={m3.onError} icon={Delete02Icon} size={20} />
                <Text className="font-sans-medium text-subtitle text-m3-on-error">{t("common.delete")}</Text>
            </Pressable>
        );

    return (
        <ReanimatedSwipeable
            {...swipeActivation}
            friction={2}
            onSwipeableWillOpen={() => {
                if (openRow !== swipe.current) {
                    closeOpenRow();
                    openRow = swipe.current;
                }
            }}
            overshootRight={false}
            ref={swipe}
            renderRightActions={renderRightActions}
            rightThreshold={40}
        >
            {children}
        </ReanimatedSwipeable>
    );
}
