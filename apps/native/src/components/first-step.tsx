import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useBarInset } from "@/navigation/tab-bar";

import { ExpenseDrawing } from "./expense-drawing";
import { Text } from "./text";

interface FirstStepProps {
    art: "Gifts" | "Rent" | "Shopping" | "Groceries";
    title: string;
    body: string;
    action: string;
    onPress: () => void;
    heading?: ReactNode;
}

export function FirstStep({ art, title, body, action, onPress, heading }: FirstStepProps) {
    const bar = useBarInset();
    const insets = useSafeAreaInsets();
    return (
        <ScrollView
            className="ios:bg-background android:bg-m3-surface flex-1"
            contentInsetAdjustmentBehavior="automatic"
            contentInset={bar}
            contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingBottom: insets.bottom + 100 }}
        >
            {heading}
            <View className="w-full max-w-[440px] flex-1 items-center justify-center gap-3 self-center py-8">
                <ExpenseDrawing preset={art} size={108} />
                <Text accessibilityRole="header" className="text-foreground text-title font-sans-bold pt-3 text-center">
                    {title}
                </Text>
                <Text className="text-muted text-body text-center">{body}</Text>
                <Pressable
                    accessibilityRole="button"
                    className="ios:bg-accent android:bg-m3-primary mt-3 rounded-full px-7 py-3.5 active:opacity-80"
                    onPress={onPress}
                >
                    <Text className="font-sans-semibold ios:text-accent-foreground android:text-m3-on-primary text-body text-center">
                        {action}
                    </Text>
                </Pressable>
            </View>
        </ScrollView>
    );
}
