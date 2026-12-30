import { Platform, useWindowDimensions } from "react-native";

export const LARGEST_STANDARD_FONT_SCALE = 1.353;
/** A title already starts large. Any larger and it leaves no room for what it is about. */
export const LARGEST_TITLE_FONT_SCALE = 1.6;

export function useAccessibilityTextSize(): boolean {
    return useWindowDimensions().fontScale > LARGEST_STANDARD_FONT_SCALE;
}

/** Android enlarges a title's lines less than its letters, which cuts the accents: there the font sets the height. */
export function useTitleLineHeight(lineHeight: number): number | undefined {
    const { fontScale } = useWindowDimensions();
    return Platform.OS === "android" && fontScale > 1 ? undefined : lineHeight;
}
