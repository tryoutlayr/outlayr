import type { ReactNode, Ref } from "react";
import { ScrollView } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from "react-native";

import { Text } from "@/components/text";
import { CARDS_WIDTH, useReadableGutter } from "@/navigation/screen-frame";
import { useBarInset } from "@/navigation/tab-bar";

interface SettingsScreenProps {
    children: ReactNode;
    footer?: string;
    /** 16 for a page of cards. */
    gutter?: number;
    keyboardShouldPersistTaps?: "always" | "handled" | "never";
    onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollRef?: Ref<ScrollViewInstance>;
}

export function SettingsScreen({
    children,
    footer,
    gutter = 20,
    keyboardShouldPersistTaps,
    onScroll,
    scrollRef,
}: SettingsScreenProps) {
    const paddingHorizontal = useReadableGutter(gutter, CARDS_WIDTH);
    const barInset = useBarInset();
    return (
        <ScrollView
            className="bg-background flex-1"
            contentContainerClassName="pb-safe-offset-10"
            contentContainerStyle={{ paddingHorizontal }}
            contentInset={barInset}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps={keyboardShouldPersistTaps}
            onScroll={onScroll}
            ref={scrollRef}
            scrollEventThrottle={16}
            // Without it `scrollTo` stops at 0, which is under the header.
            scrollToOverflowEnabled
        >
            {children}
            {footer ? <Text className="text-muted text-subtitle pt-8 text-center">{footer}</Text> : null}
        </ScrollView>
    );
}
