import type { MenuAction, NativeActionEvent } from "@expo/ui/community/menu";
import StarSolidIcon from "@hugeicons-pro/core-solid-rounded/StarIcon";
import StarIcon from "@hugeicons-pro/core-stroke-rounded/StarIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { CURRENCY_META } from "@outlayr/money/catalog";
import { FAVOURITE_CURRENCY_LIMIT } from "@outlayr/money/favourite-currencies";
import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, {
    ReduceMotion,
    useAnimatedReaction,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
    ZoomIn,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import type { CurrencyCode } from "@/domain/currency-picker-rows";
import { useLanguage, useTranslation } from "@/i18n/context";
import { currencyName } from "@/i18n/currency-name";
import { useOnChange } from "@/lib/lifecycle";
import { swipeActivation } from "@/lib/swipe-activation";
import { useHaptics } from "@/lib/use-haptics";
import { useScreenSize } from "@/navigation/screen-frame";
import { EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { StretchedMenuView } from "./action-menu";
import { MonoLabel } from "./mono-label";
import { Text } from "./text";
import { cn } from "./tw";

export function CurrencySectionHeader({ section }: { section: "favourites" | "all" }) {
    const t = useTranslation();
    return (
        <MonoLabel className="pt-4 pb-1">
            {t(section === "favourites" ? "settings.currency.favourites" : "settings.currency.all")}
        </MonoLabel>
    );
}

export function CurrencyHint() {
    const t = useTranslation();
    return <Text className="text-footnote text-muted pb-3">{t("settings.currency.favouritesHint")}</Text>;
}

// Only the tick animates on entry: an entering animation on the rows would fire on every row scrolling into view.
const TICK_ARRIVES = ZoomIn.duration(240).easing(EASE_OUT.factory()).reduceMotion(ReduceMotion.System);

// `bg-background` is required: UIKit snapshots the context-menu trigger for its platter, and a transparent one
// composites the preview over the row beneath.
const ROW_SURFACE = "flex-row items-center gap-3 bg-background py-3";

export const onSurface = (surface: string | undefined) =>
    surface === undefined ? undefined : { backgroundColor: surface };

const ROW_RULE = "border-border border-b";

const HELD_BACK = { opacity: 0 } as const;

/** How far Gesture Handler lets a finger drift sideways before it is a swipe. */
const SWIPE_START = 10;

// An SVG's first draw in an Android sheet can close the app if React is also updating the screen: the sheet is its own
// window, and Reanimated's check for that (#11151, fixed in 4.8.1) sees only the activity's. So a search draws no icon.
const DRAWS_LANE_ICON = Platform.OS !== "android";

const tick = StyleSheet.create({
    box: { height: 20, width: 20 },
    long: { height: 2, left: 4.1, top: 9, transform: [{ rotate: "-46.3deg" }], width: 14.7 },
    short: { height: 2, left: 2.6, top: 12.1, transform: [{ rotate: "45deg" }], width: 6.1 },
});

// The icon set's `Tick02Icon`, out of two strokes: see `DRAWS_LANE_ICON`.
function Tick() {
    return (
        <View style={tick.box}>
            <View className="bg-tint absolute rounded-full" style={tick.short} />
            <View className="bg-tint absolute rounded-full" style={tick.long} />
        </View>
    );
}

const LANE_WIDTH = 96;

/** `ReanimatedSwipeable` has no `allowsFullSwipe`, so it is rebuilt here. */
const FULL_SWIPE_FRACTION = 0.45;

function SwipeAction({
    accessibilityHint,
    accessibilityLabel,
    fillClassName,
    icon,
    iconColor,
    label,
    labelClassName,
    onArm,
    onPress,
    showsIcon,
    translation,
}: {
    accessibilityHint?: string;
    accessibilityLabel: string;
    fillClassName: string;
    icon: IconSvgElement;
    iconColor: string;
    label: string;
    labelClassName: string;
    onArm: (armed: boolean) => void;
    onPress: () => void;
    showsIcon: boolean;
    translation: SharedValue<number>;
}) {
    const { width } = useScreenSize();
    const threshold = width * FULL_SWIPE_FRACTION;
    const armed = useSharedValue(false);

    // Reports crossings only. Acting mid-drag freezes the row: the close is undone
    // when the gesture settles the lane open, and it can only close again after.
    useAnimatedReaction(
        () => translation.get() <= -threshold,
        (next) => {
            if (next !== armed.get()) {
                armed.set(next);
                scheduleOnRN(onArm, next);
            }
        }
    );

    const style = useAnimatedStyle(() => ({
        width: Math.max(LANE_WIDTH, -translation.get() - 12),
    }));

    // The lane follows the finger, but only this says when the threshold has been passed.
    const glyph = useAnimatedStyle(() => ({
        transform: [
            {
                scale: withTiming(translation.get() <= -threshold ? 1.35 : 1, {
                    duration: 160,
                    easing: EASE_OUT,
                }),
            },
        ],
    }));

    return (
        <Animated.View className="my-1 ml-3" style={style}>
            <Pressable
                accessibilityHint={accessibilityHint}
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                className={cn("flex-1 items-center justify-center gap-1 rounded-xl", fillClassName)}
                onPress={onPress}
            >
                <Animated.View className="size-[18px]" style={glyph}>
                    {showsIcon ? <HugeiconsIcon color={iconColor} icon={icon} size={18} strokeWidth={2} /> : null}
                </Animated.View>
                <Text className={cn("font-sans-semibold text-footnote", labelClassName)}>{label}</Text>
            </Pressable>
        </Animated.View>
    );
}

function CurrencyRowFace({
    code,
    selected,
    tickEnters,
}: {
    code: CurrencyCode;
    selected: boolean;
    tickEnters: boolean;
}) {
    const { language } = useLanguage();

    return (
        <>
            <View className="w-9 items-center">
                <Text
                    adjustsFontSizeToFit
                    className="text-body text-muted tabular-nums"
                    minimumFontScale={0.7}
                    numberOfLines={1}
                >
                    {CURRENCY_META[code].symbol}
                </Text>
            </View>
            <View className="flex-1">
                <Text className="text-body text-foreground">{currencyName(code, language)}</Text>
                <Text className="text-footnote text-muted">{code}</Text>
            </View>
            <View className="w-5 items-center">
                {selected ? (
                    <Animated.View entering={tickEnters ? TICK_ARRIVES : undefined}>
                        <Tick />
                    </Animated.View>
                ) : null}
            </View>
        </>
    );
}

export function CurrencyRowCopy({ code, selected, surface }: Pick<CurrencyRowProps, "code" | "selected" | "surface">) {
    return (
        <View className={ROW_SURFACE} style={onSurface(surface)}>
            <CurrencyRowFace code={code} selected={selected} tickEnters={false} />
        </View>
    );
}

function swipeLaneFill(refuses: boolean, favourite: boolean): string {
    if (refuses) {
        return "bg-surface-secondary";
    }
    return favourite ? "bg-danger-fill" : "bg-gold-fill";
}

interface CurrencyRowProps {
    code: CurrencyCode;
    favourite: boolean;
    full: boolean;
    /** Last of its section, so it draws no separator beneath itself. */
    last: boolean;
    onPress: () => void;
    /** `null` while no database is open, so favouriting is absent rather than dead. */
    onToggleFavourite: (() => void) | null;
    /** On Android a row outlives its search and its currency, and a touch on it must not pass to the next one. */
    query: string;
    selected: boolean;
    /** Replaces the screen's background, and stays opaque. */
    surface?: string;
    /** Held back while the list flies a copy of this row to its new section. */
    travelling: boolean;
}

export function CurrencyRow({
    code,
    favourite,
    last,
    selected,
    full,
    surface,
    travelling,
    onPress,
    onToggleFavourite,
    query,
}: CurrencyRowProps) {
    const colors = useColors();
    const haptics = useHaptics();
    const t = useTranslation();
    const swipeRef = useRef<SwipeableMethods>(null);
    const armedFullSwipe = useRef(false);
    const [touched, setTouched] = useState(false);
    const [renewed, setRenewed] = useState(0);
    const shows = `${code} ${query}`;
    const [shown, setShown] = useState(shows);
    const pressedAt = useRef<number | null>(null);
    const { language } = useLanguage();

    // Drawn anew, a row drops the press, swipe or menu it was in the middle of. Here and not in an effect, so none of
    // them ever sees the next currency.
    if (shown !== shows) {
        setShown(shows);
        if (touched) {
            setTouched(false);
            setRenewed(renewed + 1);
        }
    }
    useOnChange([renewed], () => {
        armedFullSwipe.current = false;
        return undefined;
    });

    const refuses = !favourite && full;
    const fullLabel = t("settings.currency.favouritesFull", {
        limit: FAVOURITE_CURRENCY_LIMIT,
    });
    const laneFill = swipeLaneFill(refuses, favourite);

    // Answers only the refusal this row can already see. `full` comes from a live
    // query, so two rows pressed a tick apart at seven favourites both render as
    // not-full; the caller owns the outcome haptic because only the write knows.
    const commit = () => {
        swipeRef.current?.close();
        if (refuses) {
            haptics("warning");
            return;
        }
        onToggleFavourite?.();
    };

    const renderRightActions = (_progress: SharedValue<number>, translation: SharedValue<number>) => (
        <SwipeAction
            accessibilityHint={refuses ? t("settings.currency.favouritesFullBody") : undefined}
            accessibilityLabel={
                refuses
                    ? fullLabel
                    : t(favourite ? "settings.currency.unfavourite" : "settings.currency.favourite", { code })
            }
            fillClassName={laneFill}
            icon={favourite || refuses ? StarIcon : StarSolidIcon}
            iconColor={refuses ? colors.muted : "#ffffff"}
            label={
                refuses
                    ? t("settings.currency.favouritesFullShort", {
                          limit: FAVOURITE_CURRENCY_LIMIT,
                      })
                    : t(favourite ? "settings.currency.unfavouriteAction" : "settings.currency.favouriteAction")
            }
            labelClassName={refuses ? "text-muted" : "text-white"}
            onArm={(armed) => {
                armedFullSwipe.current = armed;
            }}
            onPress={commit}
            showsIcon={DRAWS_LANE_ICON || touched}
            translation={translation}
        />
    );

    const actions: MenuAction[] = [];
    if (onToggleFavourite !== null) {
        actions.push({
            attributes: refuses ? { disabled: true } : undefined,
            id: "favourite",
            image: favourite ? "star.slash" : "star",
            title: refuses
                ? fullLabel
                : t(favourite ? "settings.currency.unfavourite" : "settings.currency.favourite", { code }),
        });
    }
    actions.push({
        id: "use",
        state: selected ? "on" : "off",
        title: t("settings.currency.use", { code }),
    });

    const onPressAction = ({ nativeEvent }: NativeActionEvent) => {
        if (nativeEvent.event === "use") {
            onPress();
            return;
        }
        commit();
    };

    return (
        <ReanimatedSwipeable
            containerStyle={travelling ? HELD_BACK : undefined}
            {...swipeActivation}
            friction={1}
            key={renewed}
            // On release rather than mid-drag: see `SwipeAction`.
            onSwipeableWillOpen={() => {
                if (!armedFullSwipe.current) {
                    return;
                }
                armedFullSwipe.current = false;
                commit();
            }}
            // Without overshoot `translation` clamps at the lane's width and can
            // never reach the full-swipe threshold.
            overshootFriction={1}
            ref={swipeRef}
            renderRightActions={onToggleFavourite === null ? undefined : renderRightActions}
            rightThreshold={40}
        >
            {/* Not swift-ui's ContextMenu: its per-row `Host` cannot fill the parent's width, so each row sat as its
                own inset card. */}
            <StretchedMenuView
                actions={actions}
                onPressAction={onPressAction}
                shouldOpenOnLongPress
                title={refuses ? t("settings.currency.favouritesFullBody") : undefined}
            >
                <Pressable
                    accessibilityLabel={[
                        ...new Set([currencyName(code, language), code, CURRENCY_META[code].symbol]),
                    ].join(", ")}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={cn(ROW_SURFACE, last ? undefined : ROW_RULE, "active:opacity-60")}
                    onPress={({ nativeEvent }) => {
                        // `@expo/ui`'s iOS sheet has no React root for Gesture Handler to cancel the press in, so a
                        // swipe for the star would also pick the currency.
                        const travelled = nativeEvent.pageX - (pressedAt.current ?? nativeEvent.pageX);
                        pressedAt.current = null;
                        if (Math.abs(travelled) > SWIPE_START) {
                            return;
                        }
                        onPress();
                    }}
                    onPressIn={({ nativeEvent }) => {
                        setTouched(true);
                        pressedAt.current = nativeEvent.pageX;
                    }}
                    style={onSurface(surface)}
                >
                    <CurrencyRowFace code={code} selected={selected} tickEnters />
                </Pressable>
            </StretchedMenuView>
        </ReanimatedSwipeable>
    );
}
