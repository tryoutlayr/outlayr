import {
    Box,
    Column,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuPopup,
    HorizontalDivider,
    RNHostView,
    Row,
    Text as ComposeText,
} from "@expo/ui/jetpack-compose";
import { clickable, defaultMinSize, padding, width } from "@expo/ui/jetpack-compose/modifiers";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { useFocusEffect } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
    createAnimatedComponent,
    interpolate,
    interpolateColor,
    useAnimatedReaction,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
} from "react-native-reanimated";

import { MaterialHost } from "@/components/material-host";
import { Ori } from "@/components/ori";
import type { LogAddRow } from "@/components/use-log-add-menu";
import { useLogAddMenu } from "@/components/use-log-add-menu";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { SPRING } from "@/theme/motion";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";
import { TourTarget } from "@/tour/tour-target";

const AnimatedPressable = createAnimatedComponent(Pressable);

const FAB_SIZE = 56;
const FAB_CORNER = 16;
const EDGE = 16;
const ICON_SIZE = 24;
const ICON_STROKE = 1.8;
const PRESSED_ALPHA = 0.12;
const FAB_ELEVATION = 6;
/** Room for the longest capture labels, Spanish and French, inside a 360 dp phone. */
const MENU_WIDTH = 272;

const LABEL_STYLE = { fontFamily: "GoogleSansFlex_500Medium", fontSize: 16, lineHeight: 24 } as const;
const CAPTURE_LABEL_STYLE = {
    fontFamily: "GoogleSansFlex_500Medium",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
} as const;

function Glyph({ icon }: { icon: IconSvgElement }) {
    const m3 = useMaterialColors();
    return (
        <View style={{ height: ICON_SIZE, width: ICON_SIZE }}>
            <HugeiconsIcon color={m3.onSurfaceVariant} icon={icon} size={ICON_SIZE} strokeWidth={ICON_STROKE} />
        </View>
    );
}

function MenuGlyph({ icon }: { icon: IconSvgElement }) {
    return (
        <RNHostView matchContents>
            <Glyph icon={icon} />
        </RNHostView>
    );
}

function CaptureIcon({ row }: { row: LogAddRow }) {
    return (
        <RNHostView matchContents>
            {row.ori === true ? <Ori pose="happy" size={ICON_SIZE} /> : <Glyph icon={row.glyph} />}
        </RNHostView>
    );
}

function MenuItem({
    glyph,
    label,
    onClick,
    position,
    trailing,
}: {
    glyph: IconSvgElement;
    label: string;
    onClick: () => void;
    position: { count: number; index: number };
    trailing?: IconSvgElement;
}) {
    const m3 = useMaterialColors();
    return (
        <DropdownMenuItem
            elementColors={{ textColor: m3.onSurface }}
            onClick={onClick}
            // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui's prop that turns on the Material 3 Expressive item
            shape={position}
        >
            <DropdownMenuItem.Text>
                <ComposeText style={LABEL_STYLE}>{label}</ComposeText>
            </DropdownMenuItem.Text>
            <DropdownMenuItem.LeadingIcon>
                <MenuGlyph icon={glyph} />
            </DropdownMenuItem.LeadingIcon>
            {trailing === undefined ? null : (
                <DropdownMenuItem.TrailingIcon>
                    <MenuGlyph icon={trailing} />
                </DropdownMenuItem.TrailingIcon>
            )}
        </DropdownMenuItem>
    );
}

function CaptureRow({ onChoose, rows }: { onChoose: (row: LogAddRow) => void; rows: readonly LogAddRow[] }) {
    const m3 = useMaterialColors();
    return (
        <Row horizontalArrangement="spaceBetween" modifiers={[width(MENU_WIDTH), padding(4, 4, 4, 4)]}>
            {rows.map((row) => (
                <Column
                    horizontalAlignment="center"
                    key={row.id}
                    modifiers={[
                        clickable(() => onChoose(row)),
                        defaultMinSize({ minHeight: 64, minWidth: 72 }),
                        padding(8, 8, 8, 8),
                    ]}
                    verticalArrangement={{ spacedBy: 4 }}
                >
                    <CaptureIcon row={row} />
                    <ComposeText color={m3.onSurface} maxLines={2} overflow="ellipsis" style={CAPTURE_LABEL_STYLE}>
                        {row.label}
                    </ComposeText>
                </Column>
            ))}
        </Row>
    );
}

export function FloatingAddButton() {
    const m3 = useMaterialColors();
    const t = useTranslation();
    const haptics = useHaptics();
    const { capture, money, more } = useLogAddMenu();
    const [open, setOpen] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const progress = useSharedValue(0);

    const close = () => {
        setMoreOpen(false);
        setOpen(false);
    };

    const toggle = () => {
        haptics("selection");
        setOpen(!open);
    };

    useFocusEffect(() => close);

    useAnimatedReaction(
        () => open,
        (expanded) => {
            progress.set(withSpring(expanded ? 1 : 0, SPRING.snappy));
        }
    );

    const choose = (row: LogAddRow) => {
        close();
        row.onPress();
    };

    // The dropdown opens above the button, so the row nearest the + is the last one drawn.
    const nearestLast = [...money].reverse();
    const count = nearestLast.length + 2;

    const fabStyle = useAnimatedStyle(() => ({
        backgroundColor: interpolateColor(progress.get(), [0, 1], [m3.primaryContainer, m3.primary]),
        borderRadius: interpolate(progress.get(), [0, 1], [FAB_CORNER, FAB_SIZE / 2]),
    }));
    const plusStyle = useAnimatedStyle(() => ({
        opacity: 1 - progress.get(),
        transform: [{ rotate: `${progress.get() * 90}deg` }],
    }));
    const closeStyle = useAnimatedStyle(() => ({
        opacity: progress.get(),
        transform: [{ rotate: `${(progress.get() - 1) * 90}deg` }],
    }));

    return (
        <>
            <MaterialHost matchContents style={{ bottom: EDGE, position: "absolute", right: EDGE }}>
                <Box>
                    <RNHostView matchContents>
                        <AnimatedPressable
                            accessibilityLabel={t("log.add.menu")}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: open }}
                            android_ripple={{ color: withAlpha(m3.onPrimaryContainer, PRESSED_ALPHA) }}
                            className="items-center justify-center overflow-hidden"
                            onPress={toggle}
                            style={[{ elevation: FAB_ELEVATION, height: FAB_SIZE, width: FAB_SIZE }, fabStyle]}
                        >
                            <Animated.View className="absolute" style={plusStyle}>
                                <HugeiconsIcon
                                    color={m3.onPrimaryContainer}
                                    icon={PlusSignIcon}
                                    size={ICON_SIZE}
                                    strokeWidth={ICON_STROKE}
                                />
                            </Animated.View>
                            <Animated.View className="absolute" style={closeStyle}>
                                <HugeiconsIcon
                                    color={m3.onPrimary}
                                    icon={Cancel01Icon}
                                    size={ICON_SIZE}
                                    strokeWidth={ICON_STROKE}
                                />
                            </Animated.View>
                        </AnimatedPressable>
                    </RNHostView>
                    <DropdownMenuPopup anchorPosition="above" expanded={open} onDismissRequest={close}>
                        <DropdownMenuGroup>
                            <Box>
                                <MenuItem
                                    glyph={more.glyph}
                                    label={more.label}
                                    onClick={() => setMoreOpen(true)}
                                    position={{ count, index: 0 }}
                                    trailing={ArrowRight01Icon}
                                />
                                <DropdownMenuPopup
                                    anchorPosition="start"
                                    expanded={moreOpen}
                                    onDismissRequest={() => setMoreOpen(false)}
                                >
                                    <DropdownMenuGroup>
                                        {more.rows.map((row, index) => (
                                            <MenuItem
                                                glyph={row.glyph}
                                                key={row.id}
                                                label={row.label}
                                                onClick={() => choose(row)}
                                                position={{ count: more.rows.length, index }}
                                            />
                                        ))}
                                    </DropdownMenuGroup>
                                </DropdownMenuPopup>
                            </Box>
                            <HorizontalDivider color={m3.outlineVariant} />
                            <CaptureRow onChoose={choose} rows={capture} />
                            <HorizontalDivider color={m3.outlineVariant} />
                            {nearestLast.map((row, index) => (
                                <MenuItem
                                    glyph={row.glyph}
                                    key={row.id}
                                    label={row.label}
                                    onClick={() => choose(row)}
                                    position={{ count, index: index + 2 }}
                                />
                            ))}
                        </DropdownMenuGroup>
                    </DropdownMenuPopup>
                </Box>
            </MaterialHost>
            <TourTarget
                id="log.add"
                radius={FAB_CORNER}
                style={{ bottom: EDGE, height: FAB_SIZE, position: "absolute", right: EDGE, width: FAB_SIZE }}
            />
        </>
    );
}
