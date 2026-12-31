import type { ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";

import { CardRowsContext } from "@/components/list/card-rows";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";

const TITLE_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-muted";
const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";

export interface SettingsCardProps {
    /** On the title's line, at the far end. */
    accessory?: ReactNode;
    children: ReactNode;
    footer?: string;
    footerLink?: { label: string; onPress: () => void };
    title?: string;
}

/** A group of rows on a rounded card. The rows are the ones in `components/list/list-row`. */
export function SettingsCard({ accessory, children, footer, footerLink, title }: SettingsCardProps) {
    return (
        <View className="pb-2.5">
            {title ? (
                <View className="flex-row items-center justify-between gap-3 px-1 pt-1 pb-2">
                    <Text accessibilityRole="header" className={cn("text-caption font-sans-bold shrink", TITLE_CLASS)}>
                        {title}
                    </Text>
                    {accessory}
                </View>
            ) : null}
            <View
                className="bg-settings-card overflow-hidden rounded-[20px] px-3"
                style={{ borderCurve: "continuous" }}
            >
                {/* Every row draws the line above itself, and the card's edge cuts off the first one. Rows can then
                    come and go, or sit inside a wrapper, without knowing their place. */}
                <View className="-mt-px">
                    <CardRowsContext value>{children}</CardRowsContext>
                </View>
            </View>
            {footer || footerLink ? (
                <View className="px-1 pt-2">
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
                </View>
            ) : null}
        </View>
    );
}
