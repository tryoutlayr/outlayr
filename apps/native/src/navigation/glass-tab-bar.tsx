import Analytics01Selected from "@hugeicons-pro/core-solid-rounded/Analytics01Icon";
import GridViewSelected from "@hugeicons-pro/core-solid-rounded/GridViewIcon";
import ProgressSelected from "@hugeicons-pro/core-solid-rounded/ProgressIcon";
import TransactionHistorySelected from "@hugeicons-pro/core-solid-rounded/TransactionHistoryIcon";
import Analytics01Icon from "@hugeicons-pro/core-stroke-rounded/Analytics01Icon";
import GridViewIcon from "@hugeicons-pro/core-stroke-rounded/GridViewIcon";
import ProgressIcon from "@hugeicons-pro/core-stroke-rounded/ProgressIcon";
import TransactionHistoryIcon from "@hugeicons-pro/core-stroke-rounded/TransactionHistoryIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { GlassView } from "expo-glass-effect";
import { useNavigation, useSegments } from "expo-router";
import { CommonActions, StackActions, useNavigationState } from "expo-router/react-navigation";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
    interpolate,
    useAnimatedReaction,
    useAnimatedStyle,
    useDerivedValue,
    useSharedValue,
    withDelay,
    withSpring,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { Text } from "@/components/text";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { useIsDark } from "@/theme/use-is-dark";

import { trackTabPress } from "./analytics";
import {
    BAR_COMPACT,
    BAR_EDGE,
    BAR_HEIGHT,
    barCollapse,
    expandBar,
    scrollTabToTop,
    useScreenReaderBar,
} from "./tab-bar";
import type { TabName } from "./tab-bar";

const PADDING = 10;
const ICON_SIZE = 26;
const REST_INSET = 4;
const REST_HEIGHT = BAR_HEIGHT - REST_INSET * 2;
const LENS_WIDTH = 116;
const LENS_HEIGHT = 74;
/** The rim that bends what is under it. Inside it the icons are drawn over the glass, which would blur them. */
const LENS_RIM = 18;
/** Clear glass brightens what is behind it, so the lens carries a shade that cancels it out. */
const LENS_SHADE = { dark: "rgba(0, 0, 0, 0.5)", light: "rgba(0, 0, 0, 0.12)" };
const PARKED = 200;
const BAR_SWELL = 0.04;
/** How far past the first and last tab the lens can be pulled, in tabs. */
const OVERPULL = 0.12;

const FOLLOW = { dampingRatio: 1, duration: 160 };
const SETTLE = { dampingRatio: 0.8, duration: 320 };
const LIFT = { dampingRatio: 0.75, duration: 260 };
/** Long enough for a tap's lens to reach the new tab before it flattens. */
const DROP_DELAY = 140;

interface TabItem {
    icon: IconSvgElement;
    label: TranslationKey;
    name: TabName;
    selected: IconSvgElement;
}

const TABS = [
    {
        icon: TransactionHistoryIcon,
        label: "nav.tab.log",
        name: "(transactions)",
        selected: TransactionHistorySelected,
    },
    {
        icon: Analytics01Icon,
        label: "nav.tab.insights",
        name: "insights",
        selected: Analytics01Selected,
    },
    { icon: ProgressIcon, label: "nav.tab.balances", name: "balances", selected: ProgressSelected },
    { icon: GridViewIcon, label: "nav.tab.explore", name: "(explore)", selected: GridViewSelected },
] as const satisfies readonly TabItem[];

const LAST = TABS.length - 1;

type Badges = Partial<Record<TabName, number>>;

function useTabsState() {
    return useNavigationState((root) => root.routes.find((route) => route.name === "(tabs)")?.state);
}

function IconRow({ badges, selected, slot }: { badges: Badges; selected: boolean; slot: number }) {
    const colors = useColors();
    return TABS.map((tab, index) => {
        const badge = badges[tab.name] ?? 0;
        return (
            <View
                accessibilityElementsHidden
                key={tab.name}
                style={[styles.slot, { left: PADDING + slot * index, width: slot }]}
            >
                <HugeiconsIcon
                    color={selected ? colors.tint : colors.foreground}
                    icon={selected ? tab.selected : tab.icon}
                    size={ICON_SIZE}
                    strokeWidth={selected ? undefined : 1.8}
                />
                {badge > 0 ? (
                    <View style={[styles.badge, { backgroundColor: colors.danger }]}>
                        <Text style={styles.badgeText}>{badge}</Text>
                    </View>
                ) : null}
            </View>
        );
    });
}

export function GlassTabBar({ badges }: { badges: Badges }) {
    const window = useWindowDimensions();
    const navigation = useNavigation();
    const segments = useSegments().join("/");
    const tabs = useTabsState();
    const colors = useColors();
    const dark = useIsDark();
    const haptic = useHaptics();
    const t = useTranslation();
    const current = tabs?.routes[tabs.index ?? 0];
    const active = Math.max(
        0,
        TABS.findIndex((tab) => tab.name === current?.name)
    );
    const full = window.width - BAR_EDGE * 2;
    const slot = (full - PADDING * 2) / TABS.length;
    const restWidth = slot + (PADDING - REST_INSET) * 2;

    /** Where the selection sits, in tabs: 1.5 is halfway between the second and the third. */
    const position = useSharedValue(active);
    const lift = useSharedValue(0);
    const hovered = useSharedValue(active);
    const opening = useSharedValue(false);
    const released = useSharedValue(false);

    useAnimatedReaction(
        () => active,
        (next, previous) => {
            if (next !== previous) {
                position.set(withSpring(next, SETTLE));
            }
        }
    );

    useScreenReaderBar();

    // A screen that opens under a collapsed bar may have nothing to scroll that would bring it back.
    useMirror([segments], () => {
        scheduleOnUI(expandBar);
    });

    const select = (index: number) => {
        const tab = TABS[index];
        if (!tab) {
            return;
        }
        scheduleOnUI(expandBar);
        trackTabPress(tab.name);
        if (index !== active) {
            navigation.dispatch({ ...CommonActions.navigate(tab.name), target: tabs?.key });
            return;
        }
        const stack = current?.state;
        if (stack?.index) {
            navigation.dispatch({ ...StackActions.popToTop(), target: stack.key });
            return;
        }
        scrollTabToTop(tab.name);
    };
    const tick = () => haptic("selection");

    const pan = usePanGesture({
        minDistance: 0,
        onBegin: ({ x }) => {
            "worklet";
            released.set(false);
            opening.set(barCollapse.get() > 0.5);
            if (opening.get()) {
                return;
            }
            const target = Math.min(LAST, Math.max(0, (x - PADDING) / slot - 0.5));
            hovered.set(Math.round(target));
            lift.set(withSpring(1, LIFT));
            position.set(withSpring(target, FOLLOW));
        },
        onFinalize: ({ canceled }) => {
            "worklet";
            if (opening.get()) {
                expandBar();
                return;
            }
            // A tap ends before the pan activates, which also reads as canceled.
            const chosen = released.get() || !canceled;
            const next = chosen ? hovered.get() : active;
            position.set(withSpring(next, SETTLE));
            lift.set(withDelay(DROP_DELAY, withSpring(0, LIFT)));
            if (chosen) {
                scheduleOnRN(select, next);
            }
        },
        onTouchesUp: () => {
            "worklet";
            released.set(true);
        },
        onUpdate: ({ x }) => {
            "worklet";
            if (opening.get()) {
                return;
            }
            const target = Math.min(LAST + OVERPULL, Math.max(-OVERPULL, (x - PADDING) / slot - 0.5));
            const nearest = Math.min(LAST, Math.max(0, Math.round(target)));
            if (nearest !== hovered.get()) {
                hovered.set(nearest);
                scheduleOnRN(tick);
            }
            position.set(withSpring(target, FOLLOW));
        },
        shouldCancelWhenOutside: false,
    });

    const center = useDerivedValue(() => PADDING + slot * (position.get() + 0.5));

    const bar = useAnimatedStyle(() => {
        const progress = barCollapse.get();
        return {
            height: interpolate(progress, [0, 1], [BAR_HEIGHT, BAR_COMPACT]),
            transform: [{ scale: 1 + BAR_SWELL * lift.get() }],
            width: interpolate(progress, [0, 1], [full, BAR_COMPACT]),
        };
    });
    // Collapsing slides everything until the selected icon is the center of the circle.
    const track = useAnimatedStyle(() => ({
        transform: [{ translateX: barCollapse.get() * (BAR_COMPACT / 2 - center.get()) }],
    }));
    const outlines = useAnimatedStyle(() => ({ opacity: interpolate(barCollapse.get(), [0, 0.6], [1, 0], "clamp") }));
    const capsule = useAnimatedStyle(() => ({
        opacity: (1 - Math.min(1, lift.get())) * interpolate(barCollapse.get(), [0, 0.6], [1, 0], "clamp"),
        transform: [
            { translateX: center.get() - restWidth / 2 },
            { scaleX: interpolate(lift.get(), [0, 1], [1, LENS_WIDTH / restWidth]) },
            { scaleY: interpolate(lift.get(), [0, 1], [1, LENS_HEIGHT / REST_HEIGHT]) },
        ],
    }));
    const shade = useAnimatedStyle(() => ({ opacity: Math.min(1, lift.get()) }));
    // Glass that reaches zero opacity never draws again, so at rest the lens waits below the screen instead.
    const lens = useAnimatedStyle(() => ({
        opacity: interpolate(lift.get(), [0, 0.4], [0.05, 1], "clamp"),
        transform: [
            { translateY: lift.get() > 0.01 ? 0 : PARKED },
            { translateX: center.get() - LENS_WIDTH / 2 },
            { scaleX: interpolate(lift.get(), [0, 1], [restWidth / LENS_WIDTH, 1]) },
            { scaleY: interpolate(lift.get(), [0, 1], [REST_HEIGHT / LENS_HEIGHT, 1]) },
        ],
    }));

    // Each window is a clipped view that moves, with its icons moved back by the same amount, so the filled icons show
    // only under the lens and the outlined ones only beside it.
    const before = useAnimatedStyle(() => ({ transform: [{ translateX: center.get() - LENS_WIDTH / 2 - full }] }));
    const beforeRow = useAnimatedStyle(() => ({ transform: [{ translateX: full + LENS_WIDTH / 2 - center.get() }] }));
    const under = useAnimatedStyle(() => ({ transform: [{ translateX: center.get() - LENS_WIDTH / 2 }] }));
    const underRow = useAnimatedStyle(() => ({ transform: [{ translateX: LENS_WIDTH / 2 - center.get() }] }));
    const middle = useAnimatedStyle(() => ({ transform: [{ translateX: center.get() - LENS_WIDTH / 2 + LENS_RIM }] }));
    const middleRow = useAnimatedStyle(() => ({
        transform: [{ translateX: LENS_WIDTH / 2 - LENS_RIM - center.get() }],
    }));
    const after = useAnimatedStyle(() => ({ transform: [{ translateX: center.get() + LENS_WIDTH / 2 }] }));
    const afterRow = useAnimatedStyle(() => ({ transform: [{ translateX: -LENS_WIDTH / 2 - center.get() }] }));

    return (
        <GestureDetector gesture={pan}>
            {/* Box only: collapsed, what is inside still reaches past the circle and would take others' taps. */}
            <Animated.View accessibilityRole="tablist" pointerEvents="box-only" style={[styles.bar, bar]}>
                <GlassView glassEffectStyle="regular" style={[StyleSheet.absoluteFill, styles.round]} />
                <Animated.View style={[styles.track, track]}>
                    <Animated.View
                        style={[
                            styles.capsule,
                            { backgroundColor: withAlpha(colors.foreground, 0.1), width: restWidth },
                            capsule,
                        ]}
                    />
                </Animated.View>
                {/* Clips the outlined icons only: clipping the glass cuts off its rim and shadow. */}
                <View style={[StyleSheet.absoluteFill, styles.round, styles.clip]}>
                    <Animated.View style={[styles.track, outlines]}>
                        <Animated.View style={[styles.track, track]}>
                            <Animated.View style={[styles.window, { width: full }, before]}>
                                <Animated.View style={[styles.track, beforeRow]}>
                                    <IconRow badges={badges} selected={false} slot={slot} />
                                </Animated.View>
                            </Animated.View>
                            <Animated.View style={[styles.window, { width: full }, after]}>
                                <Animated.View style={[styles.track, afterRow]}>
                                    <IconRow badges={badges} selected={false} slot={slot} />
                                </Animated.View>
                            </Animated.View>
                        </Animated.View>
                    </Animated.View>
                </View>
                <Animated.View style={[styles.track, track]}>
                    <Animated.View style={[styles.window, { width: LENS_WIDTH }, under]}>
                        <Animated.View style={[styles.track, underRow]}>
                            <IconRow badges={badges} selected slot={slot} />
                        </Animated.View>
                    </Animated.View>
                    <Animated.View style={[styles.lens, lens]}>
                        <Animated.View
                            style={[
                                StyleSheet.absoluteFill,
                                styles.lensRound,
                                { backgroundColor: dark ? LENS_SHADE.dark : LENS_SHADE.light },
                                shade,
                            ]}
                        />
                        {/* Its light variant is close to opaque white over another glass. */}
                        <GlassView
                            colorScheme="dark"
                            glassEffectStyle="clear"
                            style={[StyleSheet.absoluteFill, styles.lensRound]}
                        />
                    </Animated.View>
                    <Animated.View style={[styles.window, { width: LENS_WIDTH - LENS_RIM * 2 }, middle]}>
                        <Animated.View style={[styles.track, middleRow]}>
                            <IconRow badges={badges} selected slot={slot} />
                        </Animated.View>
                    </Animated.View>
                </Animated.View>
                {/* Laid out, not placed, so they shrink with the bar instead of lying over the add button. */}
                <View style={[StyleSheet.absoluteFill, styles.targets]}>
                    {TABS.map((tab, index) => (
                        <View
                            accessibilityLabel={t(tab.label)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: index === active }}
                            accessibilityValue={badges[tab.name] ? { text: String(badges[tab.name]) } : undefined}
                            accessible
                            key={tab.name}
                            onAccessibilityTap={() => select(index)}
                            style={styles.target}
                        />
                    ))}
                </View>
            </Animated.View>
        </GestureDetector>
    );
}

const styles = StyleSheet.create({
    badge: {
        alignItems: "center",
        borderRadius: 9,
        height: 18,
        justifyContent: "center",
        left: "50%",
        marginLeft: 5,
        minWidth: 18,
        paddingHorizontal: 4,
        position: "absolute",
        top: 8,
    },
    badgeText: { color: "#ffffff", fontSize: 11, fontWeight: "600", lineHeight: 14 },
    bar: { bottom: BAR_EDGE, left: BAR_EDGE, position: "absolute" },
    capsule: {
        borderCurve: "continuous",
        borderRadius: REST_HEIGHT / 2,
        height: REST_HEIGHT,
        marginTop: -REST_HEIGHT / 2,
        position: "absolute",
        top: "50%",
    },
    clip: { overflow: "hidden" },
    lens: {
        height: LENS_HEIGHT,
        marginTop: -LENS_HEIGHT / 2,
        position: "absolute",
        top: "50%",
        width: LENS_WIDTH,
    },
    lensRound: { borderRadius: LENS_HEIGHT / 2 },
    round: { borderRadius: BAR_HEIGHT / 2 },
    slot: { alignItems: "center", bottom: 0, justifyContent: "center", position: "absolute", top: 0 },
    target: { flex: 1 },
    targets: { flexDirection: "row", paddingHorizontal: PADDING },
    track: { bottom: 0, left: 0, position: "absolute", right: 0, top: 0 },
    window: { bottom: 0, left: 0, overflow: "hidden", position: "absolute", top: 0 },
});
