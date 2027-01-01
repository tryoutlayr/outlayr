import { Stack } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext, useImperativeHandle, useState } from "react";
import type { ReactNode, Ref } from "react";
import { Platform, View } from "react-native";
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";
import Animated, {
    Extrapolation,
    interpolate,
    useAnimatedReaction,
    useAnimatedRef,
    useAnimatedStyle,
    useReducedMotion,
    useScrollOffset,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { Text } from "@/components/text";
import { AreaChrome } from "@/navigation/area-chrome";
import { ScreenChrome, useInDetailPane } from "@/navigation/list-detail";
import { CARDS_WIDTH, useReadableGutter } from "@/navigation/screen-frame";
import { useAreaColors } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";

import { AreaContext } from "./area-context";
import { SettingsScreen } from "./settings-screen";

/** The page's margin, the same one `SettingsScreen` keeps. */
const CARD_GUTTER = 16;
const RADIUS = 28;
/** From the header's words to the edge of the screen: the cards' margin and a little more. */
const TEXT_INSET = 4;
/** Taller than any pull past the top. */
const OVERSCROLL = 1200;
/** From the end of the title's letters to the end of the native header. */
const BELOW_TITLE = 22;
/** How far down the status bar its clock's digits end. */
const CLOCK_BOTTOM = 0.65;
/** The header's top padding. */
const TOP_INSET = 8;
/** The height of its words, which end it. */
const WORDS = 48;
/** How far below the title the header starts to fade. */
const FADE_FROM = 20;

/** In a pane the card names the page. A view, not an empty string, so the system's back menu keeps the name. */
const NO_TITLE = { headerTitle: () => <View /> };

/** Measured from the header, because inside a sheet there is no status bar above it. */
function useTitleBottom(): number {
    return (useContext(HeaderHeightContext) ?? 0) - BELOW_TITLE;
}

export interface AreaPageProps {
    area: SettingsArea;
    children: ReactNode;
    footer?: string;
    /** `AreaAmount`, `AreaPicture`, `AreaCentered`, or anything that takes its colours from `useArea`. */
    header?: ReactNode;
    keyboardShouldPersistTaps?: "always" | "handled" | "never";
    onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollRef?: Ref<ScrollViewInstance | null>;
    /** The route's own title. Drawn only in a detail pane, on the card. */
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
    const inPane = useInDetailPane();
    const { top } = useSafeAreaInsets();
    const titleBottom = useTitleBottom();
    const scroller = useAnimatedRef<ScrollViewInstance>();
    useImperativeHandle<ScrollViewInstance | null, ScrollViewInstance | null>(scrollRef, () => scroller.current, [
        scroller,
    ]);
    const offset = useScrollOffset(scroller);
    const [height, setHeight] = useState(Number.POSITIVE_INFINITY);
    const [scrolled, setScrolled] = useState(false);
    const [behindTitle, setBehindTitle] = useState(true);
    const [behindClock, setBehindClock] = useState(true);
    useAnimatedReaction(
        () => {
            // The offset reads zero until the first report, where a short header would seem to have scrolled away.
            const bottom = scrolled ? height - offset.get() : Number.POSITIVE_INFINITY;
            return {
                clock: bottom > top * CLOCK_BOTTOM,
                // Under a header the native scroll view rests above zero, so its first report always moves this.
                scrolled: offset.get() !== 0,
                title: bottom > titleBottom,
            };
        },
        (now, before) => {
            if (Platform.OS !== "ios") {
                return;
            }
            if (now.scrolled && !before?.scrolled) {
                scheduleOnRN(setScrolled, true);
            }
            if (now.title !== before?.title) {
                scheduleOnRN(setBehindTitle, now.title);
            }
            if (now.clock !== before?.clock) {
                scheduleOnRN(setBehindClock, now.clock);
            }
        }
    );
    return (
        <>
            {inPane ? <Stack.Screen options={NO_TITLE} /> : null}
            <ScreenChrome>
                <AreaChrome
                    area={area}
                    behindClock={behindClock}
                    behindTitle={behindTitle}
                    edgeEffect={behindTitle && scrolled ? "hidden" : "automatic"}
                />
            </ScreenChrome>
            <SettingsScreen
                footer={footer}
                gutter={CARD_GUTTER}
                keyboardShouldPersistTaps={keyboardShouldPersistTaps}
                onScroll={onScroll}
                scrollRef={scroller}
            >
                <AreaTop
                    area={area}
                    offset={offset}
                    onLayout={({ nativeEvent: { layout } }) => setHeight(layout.height)}
                    scrolled={scrolled}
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
    scrolled: boolean;
    title: string;
}

function AreaTop({ area, children, offset, onLayout, scrolled, title }: AreaTopProps) {
    const { ground, ink } = useAreaColors(area);
    const gutter = useReadableGutter(CARD_GUTTER, CARDS_WIDTH);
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
                <UnderTitle offset={offset} scrolled={scrolled}>
                    <AreaContext value={area}>{children}</AreaContext>
                </UnderTitle>
            </View>
        </View>
    );
}

/** The clear iOS header shows whatever scrolls under it, so the words are gone before they reach its title. */
function UnderTitle({
    children,
    offset,
    scrolled,
}: {
    children: ReactNode;
    offset: SharedValue<number>;
    scrolled: boolean;
}) {
    const reducedMotion = useReducedMotion();
    const titleBottom = useTitleBottom();
    const [height, setHeight] = useState(0);
    const fade = useAnimatedStyle(() => {
        if (Platform.OS !== "ios" || !scrolled) {
            return { opacity: 1 };
        }
        const belowTitle = TOP_INSET - offset.get() - titleBottom;
        const gone = -Math.min(Math.max(height - WORDS, 0), WORDS);
        const opacity = interpolate(belowTitle, [gone, FADE_FROM], [0, 1], Extrapolation.CLAMP);
        return { opacity: reducedMotion ? Math.round(opacity) : opacity };
    });
    return (
        <Animated.View onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)} style={fade}>
            {children}
        </Animated.View>
    );
}
