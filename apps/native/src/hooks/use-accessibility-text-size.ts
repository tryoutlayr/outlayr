import { Platform, useWindowDimensions } from "react-native";

export const LARGEST_STANDARD_FONT_SCALE = 1.353;
/** A title already starts large. Any larger and it leaves no room for what it is about. */
export const LARGEST_TITLE_FONT_SCALE = 1.6;

export function useAccessibilityTextSize(): boolean {
    return useWindowDimensions().fontScale > LARGEST_STANDARD_FONT_SCALE;
}

/** Android scales a line's height by the whole text size, even where `maxFontSizeMultiplier` stops the letters. */
export function useCappedLineHeight(lineHeight: number, cap: number): number {
    const { fontScale } = useWindowDimensions();
    return Platform.OS === "android" && fontScale > cap ? (lineHeight * cap) / fontScale : lineHeight;
}
