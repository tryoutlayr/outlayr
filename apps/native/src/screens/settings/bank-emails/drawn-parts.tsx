import Settings01Icon from "@hugeicons-pro/core-stroke-rounded/Settings01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import type { ViewStyle } from "react-native";

import { MAIL_NAMES, MailLogo } from "./parts";

const FACE = Platform.select({ default: "sans-serif", ios: "Arial" });

// The mail sites' own look, not ours: white pages and their own blue, in the dark theme and under any accent too.
const PAGE = { ink: "#1f1f1f", line: "#dcdfe3", muted: "#5b5f64", surface: "#ffffff" } as const;

export const GMAIL = {
    ...PAGE,
    bar: "#eff3fb",
    barInk: "#444746",
    blue: "#0b57d0",
    tint: "#e8f0fe",
    tintInk: "#0842a0",
};
export const OUTLOOK = {
    ...PAGE,
    bar: "#0f6cbd",
    barInk: "#ffffff",
    blue: "#0f6cbd",
    tint: "#ebf3fc",
    tintInk: "#0f548c",
};

const SITES = { gmail: GMAIL, outlook: OUTLOOK } as const;

/** A piece of the mail site. One picture to a screen reader: the step above it already says what to press. */
export function DrawnPage({
    children,
    label,
    service,
}: {
    children: ReactNode;
    label: string;
    service: keyof typeof SITES;
}) {
    const site = SITES[service];
    return (
        <View
            accessibilityLabel={label}
            accessibilityRole="image"
            accessible
            className="-mx-3 mt-px"
            style={{ backgroundColor: site.surface }}
        >
            <View
                style={{
                    alignItems: "center",
                    backgroundColor: site.bar,
                    flexDirection: "row",
                    gap: 8,
                    height: 38,
                    paddingHorizontal: 13,
                }}
            >
                <MailLogo service={service} size={24} />
                <Ink bold={service === "outlook"} color={site.barInk} size={15} style={{ flex: 1 }}>
                    {MAIL_NAMES[service]}
                </Ink>
                <Glyph color={site.barInk} icon={Settings01Icon} size={17} />
            </View>
            <View style={{ gap: 10, padding: 14, paddingBottom: 18 }}>{children}</View>
        </View>
    );
}

interface InkProps {
    bold?: boolean;
    children: string;
    color?: string;
    lines?: number;
    size?: number;
    style?: { flex?: number; flexShrink?: number; width?: number };
}

export function Ink({ bold = false, children, color = PAGE.ink, lines = 1, size = 13, style }: InkProps) {
    return (
        <Text
            maxFontSizeMultiplier={1}
            numberOfLines={lines}
            style={[
                {
                    color,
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

export function Glyph({
    color = PAGE.muted,
    icon,
    size = 18,
}: {
    color?: string;
    icon: IconSvgElement;
    size?: number;
}) {
    return <HugeiconsIcon color={color} icon={icon} size={size} strokeWidth={1.8} />;
}

/** The site's own button, filled in its blue. */
export function Filled({ children, color, radius }: { children: ReactNode; color: string; radius: number }) {
    return (
        <View
            style={{
                alignItems: "center",
                backgroundColor: color,
                borderRadius: radius,
                flexDirection: "row",
                gap: 6,
                paddingHorizontal: 14,
                paddingVertical: 8,
            }}
        >
            {children}
        </View>
    );
}

/** The one thing to press or fill in, on the site's light blue. */
export function Marked({ children, color, style }: { children: ReactNode; color: string; style?: ViewStyle }) {
    return (
        <View style={[{ backgroundColor: color, borderRadius: 4, marginHorizontal: -6, paddingHorizontal: 6 }, style]}>
            {children}
        </View>
    );
}

export function Box({ children }: { children: ReactNode }) {
    return (
        <View
            style={{
                alignItems: "center",
                borderColor: PAGE.muted,
                borderRadius: 4,
                borderWidth: 1,
                flexDirection: "row",
                flexShrink: 1,
                minHeight: 32,
                paddingHorizontal: 9,
            }}
        >
            {children}
        </View>
    );
}
