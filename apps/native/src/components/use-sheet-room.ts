import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { isPad } from "@/lib/is-pad";

/** An iPad form sheet stops at this height, and at this far from a shorter window, or its last buttons get cut. */
const PAD_SHEET_HEIGHT = 720;
const PAD_SHEET_MARGIN = 112;

/** How tall the content of a `contentSheet` route can grow before it has to scroll. */
export function useSheetRoom(): number {
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    return isPad ? Math.min(height - PAD_SHEET_MARGIN, PAD_SHEET_HEIGHT) : height - insets.top - SHEET_CARD_GAP;
}
