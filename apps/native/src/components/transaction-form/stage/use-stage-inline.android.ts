import { useWindowDimensions } from "react-native";

import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

import type { useStageInline as useStageInlineBase } from "./use-stage-inline";

// The app bar over the keypad stage and its button. In a shorter window (a phone on its side, split screen) the
// keypad would push Save off screen.
const ROOM_FOR_KEYPAD = 560;

export const useStageInline: typeof useStageInlineBase = () => {
    const largeText = useAccessibilityTextSize();
    const { height } = useWindowDimensions();
    return largeText || height < ROOM_FOR_KEYPAD;
};
