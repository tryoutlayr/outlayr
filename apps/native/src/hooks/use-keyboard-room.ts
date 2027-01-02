import { use } from "react";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { InTabContext } from "@/navigation/tab-bar";

/** Material's bottom bar. A tab's screen ends above it, and the keyboard slides over it. */
const ANDROID_TAB_BAR = 80;

/** How much of this screen the keyboard covers on Android, where edge-to-edge stops the window resizing for it. */
export function useKeyboardRoom(): number {
    const { bottom } = useSafeAreaInsets();
    const inTab = use(InTabContext);
    const height = useKeyboardHeight();
    if (Platform.OS !== "android" || height === 0) {
        return 0;
    }
    return inTab ? Math.max(0, height - ANDROID_TAB_BAR) : height + bottom;
}
