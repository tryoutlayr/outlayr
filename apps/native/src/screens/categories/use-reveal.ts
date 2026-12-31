import { useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance, ViewInstance } from "react-native";

import { measureInWindow } from "@/tour/measure";

/** What the header covers at the top of the page, and the home indicator at its end. */
const HEADER = 140;
const FOOT = 60;
const REVEAL_AT = 0.45;

/** Scrolls a row into view, and leaves the page alone when it is already there. */
export function useReveal() {
    const scrollRef = useRef<ScrollViewInstance>(null);
    const offset = useRef(0);

    const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        offset.current = event.nativeEvent.contentOffset.y;
    };

    const reveal = async (row: ViewInstance | null) => {
        const scroll = scrollRef.current;
        if (!scroll || !row) {
            return;
        }
        const [page, target] = await Promise.all([measureInWindow(scroll), measureInWindow(row)]);
        if (!page || !target) {
            return;
        }
        const top = target.y - page.y;
        if (top >= HEADER && top + target.height <= page.height - FOOT) {
            return;
        }
        scroll.scrollTo({ animated: true, y: Math.max(0, offset.current + top - page.height * REVEAL_AT) });
    };

    return { onScroll, reveal, scrollRef };
}
