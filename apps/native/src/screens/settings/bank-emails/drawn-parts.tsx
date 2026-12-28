import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { useTheme } from "panelui-native/theme";
import type { ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import type { ViewStyle } from "react-native";

import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

const FACE = Platform.select({ default: "sans-serif", ios: "Arial" });

// The mail sites' own look, not ours: their pages stay blue and square whatever accent the app wears.
const PAGE = {
    dark: { bar: "#1e2a33", blue: "#7cbdec", fill: "#0b6aa8", picked: "#22323e", side: "#26241f", surface: "#1c1b18" },
    light: { bar: "#eaf2f8", blue: "#006cac", fill: "#006cac", picked: "#eaf2f8", side: "#f2f0ea", surface: "#ffffff" },
} as const;

export function usePage() {
    const colors = useColors();
    const { theme } = useTheme();
    return {
        ...PAGE[theme === "dark" ? "dark" : "light"],
        ink: colors.foreground,
        line: withAlpha(colors.foreground, 0.17),
        muted: withAlpha(colors.foreground, 0.69),
        ring: colors.tint,
        track: withAlpha(colors.foreground, 0.2),
    };
}

export type Page = ReturnType<typeof usePage>;

/** One picture to a screen reader: the step above it already says what to press. */
export function DrawnPage({ children, label }: { children: ReactNode; label: string }) {
    const page = usePage();
    return (
        <View
            accessibilityLabel={label}
            accessibilityRole="image"
            accessible
            style={{
                backgroundColor: page.surface,
                borderColor: page.line,
                borderRadius: 8,
                borderWidth: 1,
                marginTop: 12,
                overflow: "hidden",
            }}
        >
            {children}
        </View>
    );
}

interface InkProps {
    bold?: boolean;
    children: string;
    color?: string;
    lines?: number;
    size?: number;
    style?: { flex?: number; flexShrink?: number; minWidth?: number; width?: number };
}

export function Ink({ bold = false, children, color, lines = 1, size = 13, style }: InkProps) {
    const page = usePage();
    return (
        <Text
            maxFontSizeMultiplier={1}
            numberOfLines={lines}
            style={[
                {
                    color: color ?? page.ink,
                    flexShrink: 1,
                    fontFamily: FACE,
                    fontSize: size,
                    fontWeight: bold ? "700" : "400",
                    lineHeight: Math.round(size * 1.25),
                },
                style,
            ]}
        >
            {children}
        </Text>
    );
}

/** The accent outline around the one thing to press. */
export function Ring({ children, radius = 6, style }: { children: ReactNode; radius?: number; style?: ViewStyle }) {
    const page = usePage();
    return (
        <View style={[{ borderColor: page.ring, borderRadius: radius, borderWidth: 2, padding: 2 }, style]}>
            {children}
        </View>
    );
}

export function Glyph({ color, icon, size = 18 }: { color?: string; icon: IconSvgElement; size?: number }) {
    const page = usePage();
    return <HugeiconsIcon color={color ?? page.muted} icon={icon} size={size} strokeWidth={1.8} />;
}

export function Radio({ on, size = 13 }: { on: boolean; size?: number }) {
    const page = usePage();
    return (
        <View
            style={{
                alignItems: "center",
                borderColor: on ? page.blue : page.muted,
                borderRadius: size / 2,
                borderWidth: 1,
                height: size,
                justifyContent: "center",
                width: size,
            }}
        >
            {on ? (
                <View
                    style={{ backgroundColor: page.blue, borderRadius: size / 4, height: size / 2, width: size / 2 }}
                />
            ) : null}
        </View>
    );
}

export function Box({ children, style }: { children: ReactNode; style?: ViewStyle }) {
    const page = usePage();
    return (
        <View
            style={[
                {
                    alignItems: "center",
                    borderColor: page.muted,
                    borderRadius: 2,
                    borderWidth: 1,
                    flexDirection: "row",
                    height: 30,
                    paddingHorizontal: 8,
                },
                style,
            ]}
        >
            {children}
        </View>
    );
}

export function Filled({ children, radius = 3 }: { children: string; radius?: number }) {
    const page = usePage();
    return (
        <View style={{ backgroundColor: page.fill, borderRadius: radius, paddingHorizontal: 12, paddingVertical: 7 }}>
            <Ink bold color="#ffffff">
                {children}
            </Ink>
        </View>
    );
}
