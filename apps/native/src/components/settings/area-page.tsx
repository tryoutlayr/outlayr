import { useImperativeHandle, useState } from "react";
import type { ReactNode, Ref } from "react";
import { Platform, View } from "react-native";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";
import Animated, {
    Extrapolation,
    interpolate,
    useAnimatedRef,
    useAnimatedStyle,
    useScrollOffset,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { AreaChrome } from "@/navigation/area-chrome";
import { ScreenChrome, useInDetailPane } from "@/navigation/list-detail";
import { useReadableGutter } from "@/navigation/screen-frame";
import { useAreaColors } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";

import { AreaContext } from "./area-context";
import { SettingsScreen } from "./settings-screen";

/** The page's margin. Android's `SettingsScreen` has the same one at every width. */
const CARD_GUTTER = 16;
const RADIUS = 28;
/** From the header's words to the edge of the screen: the cards' margin and a little more. */
const TEXT_INSET = 4;
/** Taller than any pull past the top. */
const OVERSCROLL = 1200;
/** Where the title's letters end in the bar UIKit draws under the status bar. */
const TITLE_BOTTOM = 32;
/** The header's top padding. */
const TOP_INSET = 8;
/** The height of its words, which end it. */
const WORDS = 48;
/** How far below the title the header starts to fade. */
const FADE_FROM = 20;

export interface AreaPageProps {
    area: SettingsArea;
    children: ReactNode;
    footer?: string;
    /** `AreaAmount`, `AreaPicture`, `AreaCentered`, or anything that takes its colours from `useArea`. */
    header?: ReactNode;
    keyboardShouldPersistTaps?: "always" | "handled" | "never";
    onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollRef?: Ref<ScrollViewInstance | null>;
    /** The route's own title. Drawn only in a detail pane, which has no header to show it. */
    title: string;
}

/**
 * A Settings page whose top is its area's colour. It runs up under the clear native header on iOS and meets the app
 * bar, painted the same, on Android. In a detail pane it is a card with the title in it.
 */
export function AreaPage({
    area,
    children,
    footer,
    header,
    keyboardShouldPersistTaps,
    onScroll,
    scrollRef,
    title,
}: AreaPageProps) {
    const { top } = useSafeAreaInsets();
    const scroller = useAnimatedRef<ScrollViewInstance>();
    useImperativeHandle<ScrollViewInstance | null, ScrollViewInstance | null>(scrollRef, () => scroller.current);
    const offset = useScrollOffset(scroller);
    const [headerHeight, setHeaderHeight] = useState<number | null>(null);
    const [overArea, setOverArea] = useState(true);
    const [mounted, setMounted] = useState(false);
    const trackTitle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        onScroll?.(event);
        if (Platform.OS !== "ios") {
            return;
        }
        setMounted(true);
        if (headerHeight !== null) {
            setOverArea(event.nativeEvent.contentOffset.y + top + TITLE_BOTTOM < headerHeight);
        }
    };
    return (
        <>
            <ScreenChrome>
                <AreaChrome area={area} edgeEffect={overArea && mounted ? "hidden" : "automatic"} overArea={overArea} />
            </ScreenChrome>
            <SettingsScreen
                footer={footer}
                gutter={CARD_GUTTER}
                keyboardShouldPersistTaps={keyboardShouldPersistTaps}
                onScroll={trackTitle}
                scrollRef={scroller}
            >
                <AreaTop
                    area={area}
                    offset={offset}
                    onLayout={({ nativeEvent: { layout } }) => setHeaderHeight(layout.height)}
                    title={title}
                >
                    {header}
                </AreaTop>
                <View className="pt-3">{children}</View>
            </SettingsScreen>
        </>
    );
}

interface AreaTopProps {
    area: SettingsArea;
    children: ReactNode;
    offset: SharedValue<number>;
    onLayout: (event: LayoutChangeEvent) => void;
    title: string;
}

function AreaTop({ area, children, offset, onLayout, title }: AreaTopProps) {
    const { ground, ink } = useAreaColors(area);
    const readable = useReadableGutter(CARD_GUTTER);
    const gutter = Platform.OS === "ios" ? readable : CARD_GUTTER;
    const inPane = useInDetailPane();
    if (inPane) {
        return (
            <View
                className="mt-3 gap-4 overflow-hidden p-5"
                style={{ backgroundColor: ground, borderCurve: "continuous", borderRadius: RADIUS }}
            >
                <Text accessibilityRole="header" className="font-sans-bold text-2xl" style={{ color: ink }}>
                    {title}
                </Text>
                <AreaContext value={area}>{children}</AreaContext>
            </View>
        );
    }
    return (
        <View onLayout={onLayout} style={{ marginHorizontal: -gutter }}>
            {/* Behind the clear header, and behind a pull past the top. Android's bar is opaque and its overscroll
                stretches, so neither shows it there. */}
            <View
                pointerEvents="none"
                style={{
                    backgroundColor: ground,
                    bottom: "100%",
                    height: OVERSCROLL,
                    left: 0,
                    position: "absolute",
                    right: 0,
                }}
            />
            <View
                className="overflow-hidden pb-4.5"
                style={{
                    backgroundColor: ground,
                    borderBottomLeftRadius: RADIUS,
                    borderBottomRightRadius: RADIUS,
                    borderCurve: "continuous",
                    paddingHorizontal: gutter + TEXT_INSET,
                    paddingTop: TOP_INSET,
                }}
            >
                <UnderTitle offset={offset}>
                    <AreaContext value={area}>{children}</AreaContext>
                </UnderTitle>
            </View>
        </View>
    );
}

/** The clear iOS header shows whatever scrolls under it, so the words are gone before they reach its title. */
function UnderTitle({ children, offset }: { children: ReactNode; offset: SharedValue<number> }) {
    const { top } = useSafeAreaInsets();
    const [height, setHeight] = useState(0);
    const fade = useAnimatedStyle(() => {
        if (Platform.OS !== "ios") {
            return { opacity: 1 };
        }
        const belowTitle = TOP_INSET - offset.get() - top - TITLE_BOTTOM;
        const gone = -Math.min(Math.max(height - WORDS, 0), WORDS);
        return { opacity: interpolate(belowTitle, [gone, FADE_FROM], [0, 1], Extrapolation.CLAMP) };
    });
    return (
        <Animated.View onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)} style={fade}>
            {children}
        </Animated.View>
    );
}
