import type { ReactNode, Ref } from "react";
import { ScrollView } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";

import { Text } from "@/components/text";
import { CARDS_WIDTH, useReadableGutter } from "@/navigation/screen-frame";

interface SettingsScreenProps {
    children: ReactNode;
    footer?: string;
    /** iOS's rows sit further in than its cards. Here both keep the same 16dp. */
    gutter?: number;
    keyboardShouldPersistTaps?: "always" | "handled" | "never";
    onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollRef?: Ref<ScrollViewInstance>;
}

// No inset to adjust: Android's opaque app bar already starts the content below it.
export function SettingsScreen({
    children,
    footer,
    keyboardShouldPersistTaps,
    onScroll,
    scrollRef,
}: SettingsScreenProps) {
    const paddingHorizontal = useReadableGutter(16, CARDS_WIDTH);
    return (
        <ScrollView
            className="bg-m3-surface flex-1"
            contentContainerClassName="pb-safe-offset-10"
            contentContainerStyle={{ paddingHorizontal }}
            keyboardShouldPersistTaps={keyboardShouldPersistTaps}
            onScroll={onScroll}
            ref={scrollRef}
            scrollEventThrottle={16}
        >
            {children}
            {footer ? (
                <Text className="text-caption text-m3-on-surface-variant pt-8 text-center leading-5">{footer}</Text>
            ) : null}
        </ScrollView>
    );
}
