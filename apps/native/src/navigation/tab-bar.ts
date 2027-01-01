import { isLiquidGlassAvailable } from "expo-glass-effect";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { createContext, use } from "react";
import { AccessibilityInfo, useWindowDimensions } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { makeMutable, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnUI } from "react-native-worklets";

import { isPad } from "@/lib/is-pad";
import { useMirror, useOnMount } from "@/lib/lifecycle";

import { WIDE_MIN_WIDTH } from "./screen-frame";

export const BAR_EDGE = 20;
export const BAR_HEIGHT = 60;
export const BAR_COMPACT = 56;
export const BAR_GAP = 12;

/** What UIKit reserves for its own tab bar, and stops reserving once that bar is hidden. */
const BAR_INSET = { bottom: 50 };
/** What an iPad's floating tab bar takes under the status bar. */
const PAD_TABS_ROW = 64;
const TRAVEL = 16;
const SPRING = { dampingRatio: 1, duration: 300 };

const GLASS = isLiquidGlassAvailable() && !isPad;

export type TabName = "(transactions)" | "insights" | "balances" | "(runway)";

/** Our own bar on iPhone. Older iOS, iPad and the unfolded iPhone Duo keep the system one. */
export function useGlassTabBar(): boolean {
    return useWindowDimensions().width < WIDE_MIN_WIDTH && GLASS;
}

/** 0 is the full bar, 1 the circle. */
export const barCollapse = makeMutable(0);
const collapsed = makeMutable(false);
/** Where the current scroll direction started; null until the visible list reports its offset. */
const anchor = makeMutable<number | null>(null);
export const screenReader = makeMutable(false);

function setCollapsed(wanted: boolean) {
    "worklet";
    const next = wanted && !screenReader.get();
    if (next !== collapsed.get()) {
        collapsed.set(next);
        barCollapse.set(withSpring(next ? 1 : 0, SPRING));
    }
}

export function expandBar() {
    "worklet";
    anchor.set(null);
    setCollapsed(false);
}

/**
 * VoiceOver keeps the full bar: the circle's tabs are slivers, and the add button's SwiftUI menu
 * reports the spot it had before the bar collapsed.
 */
export function useScreenReaderBar() {
    useOnMount(() => {
        const update = (enabled: boolean) => {
            screenReader.set(enabled);
            scheduleOnUI(expandBar);
        };
        void AccessibilityInfo.isScreenReaderEnabled().then(update);
        const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", update);
        return () => subscription.remove();
    });
}

export function trackScroll(y: number, end: number) {
    "worklet";
    if (y <= 0) {
        expandBar();
        return;
    }
    const from = anchor.get();
    // Past the end the list springs back up on its own, which must not read as an upward scroll.
    if (from === null || y >= end) {
        anchor.set(y);
        return;
    }
    const start = collapsed.get() ? Math.max(from, y) : Math.min(from, y);
    const travelled = Math.abs(y - start) > TRAVEL;
    anchor.set(travelled ? y : start);
    if (travelled) {
        setCollapsed(!collapsed.get());
    }
}

const topScrollers = new Map<TabName, () => void>();

export function scrollTabToTop(tab: TabName) {
    topScrollers.get(tab)?.();
}

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

interface TabScrollProps {
    contentInset?: { bottom: number };
    onScroll?: (event: ScrollEvent) => void;
    scrollToOverflowEnabled?: boolean;
}

/** Spread on a tab's own scroll view: scrolling collapses the bar, and pressing the open tab scrolls to the top. */
export function useTabScroll(tab: TabName, scrollTo: (y: number) => void): TabScrollProps {
    const enabled = useGlassTabBar();
    const safeArea = useSafeAreaInsets();
    // The list starts under a transparent header, so its top is a negative offset. Folding a Duo changes it.
    const headerHeight = use(HeaderHeightContext) ?? 0;

    useMirror([tab, enabled, headerHeight], () => {
        if (!enabled) {
            return;
        }
        topScrollers.set(tab, () => scrollTo(-headerHeight));
        return () => {
            topScrollers.delete(tab);
        };
    });

    if (!enabled) {
        return {};
    }
    return {
        contentInset: BAR_INSET,
        onScroll: ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: ScrollEvent) => {
            const inset = BAR_INSET.bottom + safeArea.bottom;
            scheduleOnUI(trackScroll, contentOffset.y, contentSize.height - layoutMeasurement.height + inset);
        },
        // Without it `scrollTo` stops at 0, which is under the header.
        scrollToOverflowEnabled: true,
    };
}

/**
 * Where a tab screen without a header starts. UIKit reserves the tab bar's row only for a screen whose header was
 * hidden from the start, and after a push from one with a header it forgets until the next rotation.
 */
export function useTabsBottom(): number {
    const { top } = useSafeAreaInsets();
    if (!isPad) {
        return 0;
    }
    // A status bar alone is well under the row's height.
    return top < PAD_TABS_ROW ? top + PAD_TABS_ROW : top;
}

export const InTabContext = createContext(false);

/** Room under the bar for a scroll view inside a tab, undefined anywhere else. */
export function useBarInset() {
    const inTab = use(InTabContext);
    return useGlassTabBar() && inTab ? BAR_INSET : undefined;
}
