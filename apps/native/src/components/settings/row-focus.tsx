import { useLocalSearchParams } from "expo-router";
import { createContext, use, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Platform, View } from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInCard } from "@/components/list/card-rows";
import { cn } from "@/components/tw";
import { useOnMount, useTimers } from "@/lib/lifecycle";
import { useInDetailPane } from "@/navigation/list-detail";
import { useBarInset } from "@/navigation/tab-bar";
import { measureInWindow } from "@/tour/measure";

const FLASH_MS = 1000;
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

/** Runs before anyone scrolls, so the content's top is where the page rests: below a clear header, not at zero. */
async function reveal(scroll: ScrollViewInstance, row: ViewInstance, covered: number) {
    const content = scroll.getInnerViewRef();
    if (content === null) {
        return;
    }
    const [viewport, page, target] = await Promise.all([scroll, content, row].map(measureInWindow));
    if (!viewport || !page || !target) {
        return;
    }
    const bottom = viewport.y + viewport.height;
    if (target.y >= page.y && target.y + target.height <= bottom - covered) {
        return;
    }
    const rest = viewport.y - page.y;
    const end = Math.max(rest, page.height + covered - viewport.height);
    const wanted = target.y - page.y - viewport.height * LANDS_AT;
    scroll.scrollTo({ animated: false, y: Math.min(end, Math.max(rest, wanted)) });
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
    const scrollRef = useRef<ScrollViewInstance>(null);
    const { bottom } = useSafeAreaInsets();
    const covered = Math.max(bottom, useBarInset()?.bottom ?? 0);

    useOnMount(() => {
        if (id === undefined) {
            return;
        }
        // The rows need a frame to lay out before they can be measured.
        timers.frame(() => {
            timers.frame(() => {
                if (node.current === null || scrollRef.current === null) {
                    return;
                }
                void reveal(scrollRef.current, node.current, covered).then(() => {
                    setFlashing(true);
                    timers.after(FLASH_MS, () => setFlashing(false));
                });
            });
        });
    });

    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider.
    return <RowFocusContext value={{ flashing, id, node }}>{children({ scrollRef })}</RowFocusContext>;
}

const FLASH_CLASS = Platform.OS === "android" ? "bg-m3-surface-container-high" : "bg-surface-secondary";
const PAGE_BLEED = Platform.OS === "android" ? "-mx-4 px-4" : "-mx-5 px-5";

/** Marks the row a search entry with this `id` lands on. */
export function RowAnchor({ children, id }: { children: ReactNode; id: string }) {
    const focus = use(RowFocusContext);
    const inCard = useInCard();
    const wanted = focus?.id === id;
    return (
        <View
            className={wanted && focus.flashing ? cn(FLASH_CLASS, inCard ? "-mx-3 px-3" : PAGE_BLEED) : undefined}
            collapsable={false}
            ref={wanted ? focus.node : undefined}
        >
            {children}
        </View>
    );
}
