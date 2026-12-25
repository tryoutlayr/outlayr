import { Button, Host, Image, Menu, RNHostView, Section, Text } from "@expo/ui/swift-ui";
import { accessibilityHint, accessibilityLabel } from "@expo/ui/swift-ui/modifiers";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Fab } from "panelui-native/components/fab";
import { useGlassMaterial } from "panelui-native/primitives/glass";
import { useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
    useAnimatedReaction,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScopedVariables } from "uniwind";

import type { AddRow } from "@/components/use-log-add-menu";
import { useLogAddMenu } from "@/components/use-log-add-menu";
import { useOpenOri } from "@/hooks/use-open-ori";
import { useTranslation } from "@/i18n/context";
import { useAddMenu, useOpenAddMenu } from "@/navigation/add-menu";
import type { AddSection } from "@/navigation/add-menu";
import { BAR_COMPACT, BAR_EDGE, BAR_GAP, BAR_HEIGHT, barCollapse, useGlassTabBar } from "@/navigation/tab-bar";
import { useColors } from "@/theme/use-colors";
import { TourTarget } from "@/tour/tour-target";

const BOTTOM_INSET = 16;
const EDGE_INSET = 20;
const TRIGGER_SIZE = 64;
const TRIGGER_ICON_SIZE = 26;

/** How far the button drops to line up with the collapsed bar. */
const DOCKED_LIFT = BAR_HEIGHT + BAR_GAP;
const DOCKED_BOTTOM = BAR_EDGE + DOCKED_LIFT;
/** Below the screen edge, shadow included. */
const PARKED = DOCKED_BOTTOM + BAR_COMPACT + 24;
const PARK = { dampingRatio: 1, duration: 300 };

// SwiftUI reads a second `Text` in a menu row's label as its subtitle, so the description needs no layout of ours.
function MenuRow({ row }: { row: AddRow }) {
    return (
        <Button onPress={row.onPress}>
            {[
                <Text key="label">{row.label}</Text>,
                ...(row.description === undefined ? [] : [<Text key="description">{row.description}</Text>]),
                <Image key="icon" systemName={row.icon} />,
            ]}
        </Button>
    );
}

function LogRows() {
    const { more, rows } = useLogAddMenu();
    return (
        <>
            {rows.map((row) => (
                <MenuRow key={row.id} row={row} />
            ))}
            <Menu
                label={
                    <>
                        <Text>{more.label}</Text>
                        <Text>{more.description}</Text>
                        <Image systemName={more.icon} />
                    </>
                }
            >
                {more.rows.map((row) => (
                    <MenuRow key={row.id} row={row} />
                ))}
            </Menu>
        </>
    );
}

function SectionRows({ sections }: { sections: readonly AddSection[] }) {
    return (
        <>
            {sections.map((section) => (
                <Section key={section.id} title={section.title}>
                    {section.rows.map((row) => (
                        <MenuRow key={row.id} row={row} />
                    ))}
                </Section>
            ))}
        </>
    );
}

function AddTrigger({
    children,
    label,
    onTap = null,
    size,
}: {
    children: ReactNode;
    label: string;
    /** Takes the tap, which leaves the menu for a hold. */
    onTap?: (() => void) | null;
    size: number;
}) {
    const t = useTranslation();
    const { tint, accentForeground } = useColors();
    const glassDrawn = useGlassMaterial();
    return (
        <Host ignoreSafeArea="keyboard" style={{ height: size, width: size }}>
            <Menu
                modifiers={[
                    accessibilityLabel(label),
                    ...(onTap === null ? [] : [accessibilityHint(t("log.add.holdHint"))]),
                ]}
                onPrimaryAction={onTap ?? undefined}
                label={
                    <RNHostView matchContents>
                        {/* The menu owns the tap: a pressable in front of it would take the touch. */}
                        <View accessibilityElementsHidden pointerEvents="none" style={{ height: size, width: size }}>
                            <ScopedVariables variables={{ "--color-primary": tint }}>
                                <Fab
                                    accessibilityLabel={label}
                                    glass
                                    icon={
                                        <HugeiconsIcon
                                            color={glassDrawn ? tint : accentForeground}
                                            icon={PlusSignIcon}
                                            size={TRIGGER_ICON_SIZE}
                                            strokeWidth={2.2}
                                        />
                                    }
                                    size={size === TRIGGER_SIZE ? "lg" : "md"}
                                />
                            </ScopedVariables>
                        </View>
                    </RNHostView>
                }
            >
                {children}
            </Menu>
        </Host>
    );
}

/** UIKit's bar, which the Log's insets include and a screen over the tabs does not see. */
const SYSTEM_BAR = 49;

/** The middle of the button the Log shows, from the right and the bottom edge of the window. */
export function useAddButtonSpot() {
    const docked = useGlassTabBar();
    const insets = useSafeAreaInsets();
    return docked
        ? {
              right: EDGE_INSET + BAR_COMPACT / 2,
              up: () => DOCKED_BOTTOM + BAR_COMPACT / 2 - barCollapse.get() * DOCKED_LIFT,
          }
        : {
              right: EDGE_INSET + TRIGGER_SIZE / 2,
              up: () => insets.bottom + SYSTEM_BAR + BOTTOM_INSET + TRIGGER_SIZE / 2,
          };
}

/** The Log's own button. Beside our tab bar it is `DockedAddButton`, which outlives a tab switch. */
export function FloatingAddButton() {
    const docked = useGlassTabBar();
    const insets = useSafeAreaInsets();
    const t = useTranslation();
    const openOri = useOpenOri();
    useAddMenu(docked ? "log" : null);
    if (docked) {
        return null;
    }
    return (
        <View pointerEvents="box-none" style={[styles.floating, { bottom: insets.bottom + BOTTOM_INSET }]}>
            <AddTrigger label={t("log.add.menu")} onTap={openOri} size={TRIGGER_SIZE}>
                <LogRows />
            </AddTrigger>
            <TourTarget id="log.add" radius={TRIGGER_SIZE / 2} style={StyleSheet.absoluteFill} />
        </View>
    );
}

/** One button for every tab, beside our tab bar. The open screen says what it adds through `useAddMenu`. */
export function DockedAddButton() {
    const t = useTranslation();
    const menu = useOpenAddMenu();
    const openOri = useOpenOri();
    const [pressed, setPressed] = useState(false);
    const reducedMotion = useReducedMotion();
    const shown = menu !== null;
    const parked = useSharedValue(shown ? 0 : PARKED);

    useAnimatedReaction(
        () => shown,
        (next, previous) => {
            // The first run counts too: the open screen's menu can arrive before it.
            if (next !== previous) {
                parked.set(withSpring(next ? 0 : PARKED, PARK));
            }
        }
    );
    // Moved, never faded: glass that reaches zero opacity does not draw again.
    const place = useAnimatedStyle(() => ({
        transform: [{ translateY: barCollapse.get() * DOCKED_LIFT + parked.get() }],
    }));

    const own = menu === "log" ? null : menu;
    const rows = own?.sections.flatMap((section) => section.rows) ?? [];
    const only = rows.length === 1 ? rows[0] : undefined;

    return (
        <Animated.View
            accessibilityElementsHidden={!shown}
            pointerEvents={shown ? "box-none" : "none"}
            style={[styles.docked, place]}
        >
            <Animated.View
                accessibilityElementsHidden={only !== undefined}
                style={{
                    transform: [{ scale: pressed && !reducedMotion ? 0.94 : 1 }],
                    transitionDuration: 120,
                    transitionProperty: "transform",
                }}
            >
                <AddTrigger
                    label={own?.label ?? t("log.add.menu")}
                    onTap={own === null ? openOri : null}
                    size={BAR_COMPACT}
                >
                    {own === null ? <LogRows /> : <SectionRows sections={own.sections} />}
                </AddTrigger>
            </Animated.View>
            {/* Over the menu instead of replacing it, which would rebuild the glass on every push. */}
            {only === undefined ? null : (
                <Pressable
                    accessibilityLabel={only.label}
                    accessibilityRole="button"
                    onPress={only.onPress}
                    onPressIn={() => setPressed(true)}
                    onPressOut={() => setPressed(false)}
                    style={StyleSheet.absoluteFill}
                />
            )}
            {own === null ? (
                <TourTarget id="log.add" key="log" radius={BAR_COMPACT / 2} style={StyleSheet.absoluteFill} />
            ) : (
                <TourTarget id="balances.add" key="balances" radius={BAR_COMPACT / 2} style={StyleSheet.absoluteFill} />
            )}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    docked: {
        bottom: DOCKED_BOTTOM,
        height: BAR_COMPACT,
        position: "absolute",
        right: EDGE_INSET,
        width: BAR_COMPACT,
    },
    floating: { height: TRIGGER_SIZE, position: "absolute", right: EDGE_INSET, width: TRIGGER_SIZE },
});
