import { useState } from "react";
import type { ReactNode } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { cardLeaves, createCardWatch, rowsClose } from "@/components/list/card-motion";
import { CardRowText } from "@/components/list/card-row-text";
import { CardRowMountContext, CardRowsContext } from "@/components/list/card-rows";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLayoutMirror } from "@/lib/lifecycle";

const TITLE_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-muted";
const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";

export interface SettingsCardProps {
    /** On the title's line, at the far end. The largest text sizes put it below the title. */
    accessory?: ReactNode;
    children: ReactNode;
    footer?: string;
    footerLink?: { label: string; onPress: () => void };
    /** The card fades and closes when it unmounts, as it does with its last row. Not for one that another replaces. */
    leaves?: boolean;
    title?: string;
}

/**
 * A group of rows on a rounded card. The rows are the ones in `components/list/list-row`. Its edge, and the cards
 * below it, slide when a row comes or goes; `CardRow` around that row fades it.
 */
export function SettingsCard({ accessory, children, footer, footerLink, leaves = false, title }: SettingsCardProps) {
    const [watch] = useState(createCardWatch);
    useLayoutMirror([watch, useWindowDimensions()], () => {
        watch.show();
        return undefined;
    });
    useLayoutMirror([watch, leaves], () => () => watch.hide(leaves));
    return (
        <Animated.View
            className={cn("pb-2.5", leaves && "overflow-hidden")}
            exiting={leaves ? cardLeaves : undefined}
            layout={rowsClose}
        >
            {title ? <CardTitle accessory={accessory} title={title} /> : null}
            <Animated.View
                className="bg-settings-card overflow-hidden rounded-[20px] px-3"
                layout={rowsClose}
                style={{ borderCurve: "continuous" }}
            >
                {/* Every row draws the line above itself, and the card's edge cuts off the first one. Rows can then
                    come and go, or sit inside a wrapper, without knowing their place. */}
                <LayoutAnimationConfig skipEntering skipExiting>
                    {/* A flattened view has no tag for the config to find. */}
                    <View className="-mt-px" collapsable={false}>
                        <CardRowMountContext value={watch.rowMounted}>
                            <CardRowsContext value>{children}</CardRowsContext>
                        </CardRowMountContext>
                    </View>
                </LayoutAnimationConfig>
            </Animated.View>
            {footer || footerLink ? (
                <Animated.View className="px-1 pt-2" layout={rowsClose}>
                    {footer ? <Text className="text-footnote text-muted">{footer}</Text> : null}
                    {footerLink ? (
                        <Pressable
                            accessibilityRole="link"
                            className="min-h-11 justify-center self-start active:opacity-60"
                            onPress={footerLink.onPress}
                        >
                            <Text className={cn("text-footnote font-sans-semibold", LINK_CLASS)}>
                                {footerLink.label}
                            </Text>
                        </Pressable>
                    ) : null}
                </Animated.View>
            ) : null}
        </Animated.View>
    );
}

function CardTitle({ accessory, title }: { accessory: ReactNode; title: string }) {
    if (useAccessibilityTextSize()) {
        return (
            <View className="gap-1 px-1 pt-1 pb-2">
                <CardRowText
                    accessibilityRole="header"
                    className={cn("text-caption font-sans-bold", TITLE_CLASS)}
                    lineHeight={19}
                    size={14}
                >
                    {title}
                </CardRowText>
                {accessory ? <View className="items-start">{accessory}</View> : null}
            </View>
        );
    }
    return (
        <View className="flex-row items-center justify-between gap-3 px-1 pt-1 pb-2">
            <Text accessibilityRole="header" className={cn("text-caption font-sans-bold shrink", TITLE_CLASS)}>
                {title}
            </Text>
            {accessory}
        </View>
    );
}
