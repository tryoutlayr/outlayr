import Animated, { SlideInUp, SlideOutUp } from "react-native-reanimated";

import { NoticeSlip } from "@/components/notice-slip";
import { useTranslation } from "@/i18n/context";
import { useOnMount, useOnUnmount, useTimers } from "@/lib/lifecycle";

const TOP_OFFSET = 72;

export interface SavedNotice {
    onClosed: () => void;
    onUndo: () => void;
    title: string;
}

/** The root's toasts sit under this screen, so what is saved while it stays open is said, and undone, here. */
export function OriSavedSlip({
    durationMs,
    notice,
    onHide,
}: {
    durationMs: number;
    notice: SavedNotice;
    onHide: () => void;
}) {
    const t = useTranslation();
    const timers = useTimers();
    useOnMount(() => timers.after(durationMs, onHide));
    useOnUnmount(notice.onClosed);
    return (
        <Animated.View
            entering={SlideInUp.duration(320)}
            exiting={SlideOutUp.duration(260)}
            pointerEvents="box-none"
            style={{ left: 16, position: "absolute", right: 16, top: TOP_OFFSET }}
        >
            <NoticeSlip
                actionLabel={t("common.undo")}
                onAction={() => {
                    notice.onUndo();
                    onHide();
                }}
                onDismiss={onHide}
                title={notice.title}
                tone={{ kind: "cleared" }}
            />
        </Animated.View>
    );
}
