import { useLocalSearchParams } from "expo-router";
import { createContext, use, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { Platform, View } from "react-native";
import type { ViewInstance } from "react-native";

import { useInCard } from "@/components/list/card-rows";
import { cn } from "@/components/tw";
import { useOnMount, useTimers } from "@/lib/lifecycle";
import { useInDetailPane } from "@/navigation/list-detail";
import { useTourScrollReveal } from "@/tour/use-tour-scroll-reveal";

const FLASH_MS = 1000;

/** The row a search result asked for, when its page opens in a detail pane, which has no route params of its own. */
export const PaneRowContext = createContext<string | undefined>(undefined);

const RowFocusContext = createContext<{
    flashing: boolean;
    id: string | undefined;
    node: RefObject<ViewInstance | null>;
} | null>(null);

type RowFocusScroll = Pick<ReturnType<typeof useTourScrollReveal>, "onScroll" | "scrollRef">;

/** Wraps a page whose rows Settings search can land on: it scrolls to the `RowAnchor` in `?focus=` and flashes it. */
export function RowFocus({ children }: { children: (scroll: RowFocusScroll) => ReactNode }) {
    const inPane = useInDetailPane();
    const paneRow = use(PaneRowContext);
    const { focus } = useLocalSearchParams<{ focus?: string }>();
    const id = inPane ? paneRow : focus;
    const node = useRef<ViewInstance>(null);
    const [flashing, setFlashing] = useState(false);
    const timers = useTimers();
    const { onScroll, reveal, scrollRef } = useTourScrollReveal();

    useOnMount(() => {
        if (id === undefined) {
            return;
        }
        // The rows need a frame to lay out before they can be measured.
        timers.frame(() => {
            timers.frame(() => {
                if (node.current === null) {
                    return;
                }
                void reveal(node.current).then(() => {
                    setFlashing(true);
                    timers.after(FLASH_MS, () => setFlashing(false));
                });
            });
        });
    });

    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider.
    return <RowFocusContext value={{ flashing, id, node }}>{children({ onScroll, scrollRef })}</RowFocusContext>;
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
