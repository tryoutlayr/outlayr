import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { SPRING } from "@/theme/motion";

import { cn } from "../tw";

/** The card's visible thickness, and how far its face travels under a finger. */
const LIP = 5;

interface ChoiceCardProps {
    accessibilityHint?: string;
    accessibilityLabel?: string;
    accessibilityRole: "button" | "checkbox" | "radio";
    children: ReactNode;
    className?: string;
    disabled?: boolean;
    onPress: () => void;
    selected: boolean;
}

/** A key that sinks onto its own lip. The border keeps one width, so selecting never moves what is inside. */
export function ChoiceCard({
    accessibilityHint,
    accessibilityLabel,
    accessibilityRole,
    children,
    className,
    disabled = false,
    onPress,
    selected,
}: ChoiceCardProps) {
    const press = useSharedValue(0);
    const faceStyle = useAnimatedStyle(() => ({ transform: [{ translateY: press.get() * LIP }] }));
    return (
        <Pressable
            accessibilityHint={accessibilityHint}
            accessibilityLabel={accessibilityLabel}
            accessibilityRole={accessibilityRole}
            accessibilityState={accessibilityRole === "button" ? { disabled } : { checked: selected, disabled }}
            disabled={disabled}
            onPress={onPress}
            onPressIn={() => press.set(withSpring(1, SPRING.press))}
            onPressOut={() => press.set(withSpring(0, SPRING.settle))}
            style={{ paddingBottom: LIP }}
        >
            <View
                className={cn("absolute inset-x-0 bottom-0 rounded-[20px]", selected ? "bg-fr-ink" : "bg-fr-rule")}
                style={{ top: LIP }}
            />
            <Animated.View
                className={cn(
                    "rounded-[20px]",
                    selected ? "border-fr-ink bg-fr-marker" : "border-fr-rule bg-fr-card",
                    className
                )}
                style={[{ borderWidth: 2.5 }, faceStyle]}
            >
                {children}
            </Animated.View>
        </Pressable>
    );
}
