import { Button, Host, Image, Menu, RNHostView, Text } from "@expo/ui/swift-ui";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Fab } from "panelui-native/components/fab";
import { useGlassMaterial } from "panelui-native/primitives/glass";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScopedVariables } from "uniwind";

import type { AddMenuRow } from "@/components/use-log-add-menu";
import { useLogAddMenu } from "@/components/use-log-add-menu";
import { useTranslation } from "@/i18n/context";
import { BAR_COMPACT, BAR_EDGE, BAR_GAP, BAR_HEIGHT, barCollapse, useGlassTabBar } from "@/navigation/tab-bar";
import { useColors } from "@/theme/use-colors";
import { TourTarget } from "@/tour/tour-target";

const BOTTOM_INSET = 16;
const EDGE_INSET = 20;
const TRIGGER_SIZE = 64;
const TRIGGER_ICON_SIZE = 26;

// SwiftUI reads a second `Text` in a menu row's label as its subtitle, so the description needs no layout of ours.
function MenuRow({ row }: { row: AddMenuRow }) {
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

/** How far the button drops to line up with the collapsed bar. */
const DOCKED_LIFT = BAR_HEIGHT + BAR_GAP;

export function FloatingAddButton() {
    const docked = useGlassTabBar();
    const insets = useSafeAreaInsets();
    return docked ? (
        <AddButton bottom={BAR_EDGE + DOCKED_LIFT} drops size={BAR_COMPACT} />
    ) : (
        <AddButton bottom={insets.bottom + BOTTOM_INSET} size={TRIGGER_SIZE} />
    );
}

function AddButton({ bottom, drops = false, size }: { bottom: number; drops?: boolean; size: number }) {
    const { tint, accentForeground } = useColors();
    const glassDrawn = useGlassMaterial();
    const t = useTranslation();
    const { more, rows } = useLogAddMenu();
    const drop = useAnimatedStyle(() => ({
        transform: [{ translateY: drops ? barCollapse.get() * DOCKED_LIFT : 0 }],
    }));

    return (
        <Animated.View
            pointerEvents="box-none"
            style={[{ bottom, height: size, position: "absolute", right: EDGE_INSET, width: size }, drop]}
        >
            <Host ignoreSafeArea="keyboard" style={{ height: size, width: size }}>
                <Menu
                    label={
                        <RNHostView matchContents>
                            {/* The menu owns the tap: a pressable in front of it would take the touch. */}
                            <View pointerEvents="none" style={{ height: size, width: size }}>
                                <ScopedVariables variables={{ "--color-primary": tint }}>
                                    <Fab
                                        accessibilityLabel={t("log.add.menu")}
                                        glass
                                        icon={
                                            <HugeiconsIcon
                                                color={glassDrawn ? tint : accentForeground}
                                                icon={PlusSignIcon}
                                                size={TRIGGER_ICON_SIZE}
                                                strokeWidth={2.2}
                                            />
                                        }
                                        size={drops ? "md" : "lg"}
                                    />
                                </ScopedVariables>
                            </View>
                        </RNHostView>
                    }
                >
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
                </Menu>
            </Host>
            <TourTarget id="log.add" radius={size / 2} style={{ height: size, position: "absolute", width: size }} />
        </Animated.View>
    );
}
