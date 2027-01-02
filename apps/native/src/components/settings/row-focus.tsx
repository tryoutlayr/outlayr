import { useLocalSearchParams } from "expo-router";
import { createContext, use, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Platform, View } from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import Animated, { FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInCard } from "@/components/list/card-rows";
import { cn } from "@/components/tw";
import { useOnMount, useTimers } from "@/lib/lifecycle";
import { useInDetailPane } from "@/navigation/list-detail";
import { useBarInset } from "@/navigation/tab-bar";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { measureInWindow } from "@/tour/measure";

/** How long the mark stays once its row has settled, before it fades. */
const FLASH_MS = 1200;
const FLASH_FADE_MS = 300;
/** Native controls above a row can still grow after the first landing, and push it out of view. */
const SETTLED_MS = 400;
/** How far down the page a row lands when the page has to scroll to it. */
const LANDS_AT = 0.35;

/** The row a search result asked for, when its page opens in a detail pane, which has no route params of its own. */
export const PaneRowContext = createContext<string | undefined>(undefined);

const RowFocusContext = createContext<{
    flashing: boolean;
    id: string | undefined;
    node: RefObject<ViewInstance | null>;
} | null>(null);

interface RowFocusScroll {
    scrollRef: RefObject<ScrollViewInstance | null>;
}

/** Scrolls a page only when the row is not already clear of its header and the tab bar, and never past its ends. */
export function useRowReveal() {
    const scrollRef = useRef<ScrollViewInstance>(null);
    // Where the content starts before anyone scrolls: below a clear header, not at the viewport's top.
    const top = useRef<number>(null);
    const timers = useTimers();
    const { bottom } = useSafeAreaInsets();
    const covered = Math.max(bottom, useBarInset()?.bottom ?? 0);

    const laidOut = () =>
        new Promise<void>((resolve) => {
            timers.frame(() => timers.frame(() => resolve()));
        });

    const measurePage = async () => {
        const content = scrollRef.current?.getInnerViewRef();
        const page = content ? await measureInWindow(content) : null;
        if (top.current === null) {
            top.current = page?.y ?? null;
        }
        return page;
    };

    useOnMount(() => {
        void laidOut().then(measurePage);
    });

    const reveal = async (row: ViewInstance) => {
        await laidOut();
        const scroll = scrollRef.current;
        if (scroll === null) {
            return;
        }
        const [page, viewport, target] = await Promise.all([
            measurePage(),
            measureInWindow(scroll),
            measureInWindow(row),
        ]);
        if (!page || !viewport || !target || top.current === null) {
            return;
        }
        if (target.y >= top.current && target.y + target.height <= viewport.y + viewport.height - covered) {
            return;
        }
        const rest = viewport.y - top.current;
        const end = Math.max(rest, page.height + covered - viewport.height);
        const wanted = target.y - page.y - viewport.height * LANDS_AT;
        scroll.scrollTo({ animated: false, y: Math.min(end, Math.max(rest, wanted)) });
        await laidOut();
    };

    return { reveal, scrollRef };
}

/** Wraps a page whose rows Settings search can land on: it scrolls to the `RowAnchor` in `?focus=` and flashes it. */
export function RowFocus({ children }: { children: (scroll: RowFocusScroll) => ReactNode }) {
    const inPane = useInDetailPane();
    const paneRow = use(PaneRowContext);
    const { focus } = useLocalSearchParams<{ focus?: string }>();
    const id = inPane ? paneRow : focus;
    const node = useRef<ViewInstance>(null);
    const [flashing, setFlashing] = useState(false);
    const timers = useTimers();
    const { reveal, scrollRef } = useRowReveal();

    useOnMount(() => {
        const row = node.current;
        if (id === undefined || row === null) {
            return;
        }
        void reveal(row).then(() => {
            setFlashing(true);
            timers.after(SETTLED_MS, async () => {
                await reveal(row);
                timers.after(FLASH_MS, () => setFlashing(false));
            });
        });
    });

    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider.
    return <RowFocusContext value={{ flashing, id, node }}>{children({ scrollRef })}</RowFocusContext>;
}

const PAGE_BLEED = Platform.OS === "android" ? "-inset-x-4" : "-inset-x-5";

// iOS washes with the tint, as the form does behind the active word: its surface steps are too close to be noticed.
function RowFlash() {
    const inCard = useInCard();
    const { tint } = useColors();
    return (
        <Animated.View
            className={cn("bg-m3-primary-container absolute inset-y-0", inCard ? "-inset-x-3" : PAGE_BLEED)}
            exiting={FadeOut.duration(FLASH_FADE_MS)}
            pointerEvents="none"
            style={Platform.OS === "android" ? undefined : { backgroundColor: withAlpha(tint, 0.13) }}
        />
    );
}

/** Marks the row a search entry with this `id` lands on. */
export function RowAnchor({ children, id }: { children: ReactNode; id: string }) {
    const focus = use(RowFocusContext);
    const wanted = focus?.id === id;
    return (
        <View collapsable={false} ref={wanted ? focus.node : undefined}>
            {wanted && focus.flashing ? <RowFlash /> : null}
            {children}
        </View>
    );
}
