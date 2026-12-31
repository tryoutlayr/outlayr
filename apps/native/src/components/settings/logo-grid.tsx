import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

export interface LogoGridItem {
    id: string;
    label: string;
    /** A `LogoTile`, an `IconTile` at 40, or any 40pt tile. */
    logo: ReactNode;
    onPress: () => void;
}

export interface LogoGridProps {
    columns?: 3 | 4 | 5;
    items: readonly LogoGridItem[];
    /** `rail` is one row that scrolls sideways past the card's edge. The largest text sizes list either one by line. */
    layout?: "grid" | "rail";
}

const BASIS = { 3: "w-1/3", 4: "w-1/4", 5: "w-1/5" } as const;

function LogoLine({ item }: { item: LogoGridItem }) {
    return (
        <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="button"
            className="flex-row items-center gap-3 py-2 active:opacity-60"
            onPress={item.onPress}
        >
            {item.logo}
            <Text className="text-subtitle font-sans-semibold text-foreground flex-1">{item.label}</Text>
        </Pressable>
    );
}

function LogoButton({ className, item }: { className: string; item: LogoGridItem }) {
    return (
        <Pressable
            accessibilityLabel={item.label}
            accessibilityRole="button"
            className={cn("items-center gap-1.5 px-0.5 py-1.5 active:opacity-60", className)}
            onPress={item.onPress}
        >
            {item.logo}
            <Text className="text-label font-sans-semibold text-foreground text-center" numberOfLines={3}>
                {item.label}
            </Text>
        </Pressable>
    );
}

/** Things to connect or import, each its own logo and name. Goes in a `SettingsCard`. */
export function LogoGrid({ columns = 4, items, layout = "grid" }: LogoGridProps) {
    const largeText = useAccessibilityTextSize();
    if (largeText) {
        return (
            <View className="py-1">
                {items.map((item) => (
                    <LogoLine item={item} key={item.id} />
                ))}
            </View>
        );
    }
    if (layout === "rail") {
        return (
            <ScrollView
                className="-mx-3"
                contentContainerClassName="px-2 py-2"
                horizontal
                showsHorizontalScrollIndicator={false}
            >
                {items.map((item) => (
                    <LogoButton className="w-[74px]" item={item} key={item.id} />
                ))}
            </ScrollView>
        );
    }
    return (
        <View className="flex-row flex-wrap py-2">
            {items.map((item) => (
                <LogoButton className={BASIS[columns]} item={item} key={item.id} />
            ))}
        </View>
    );
}
