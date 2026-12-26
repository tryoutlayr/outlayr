import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { LARGEST_STANDARD_FONT_SCALE, useCappedLineHeight } from "@/hooks/use-accessibility-text-size";

/** Centered on the row `ModalClose` draws, so it goes in the same view as that button. */
export function ModalTitle({ children }: { children: string }) {
    const { top } = useSafeAreaInsets();
    const lineHeight = useCappedLineHeight(26, LARGEST_STANDARD_FONT_SCALE);
    return (
        <View
            className="absolute inset-x-16 justify-center"
            pointerEvents="none"
            style={Platform.OS === "android" ? { height: 64, top } : { height: 44, top: 16 }}
        >
            <Text
                accessibilityRole="header"
                className="text-foreground font-sans-semibold text-title text-center"
                maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                numberOfLines={1}
                style={{ lineHeight }}
            >
                {children}
            </Text>
        </View>
    );
}
