import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FilledButton } from "@/components/filled-button";
import type { FilledButtonProps } from "@/components/filled-button";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";

/**
 * Android only, and laid out under the scroller: react-native-screens' own sheet footer crashes when the keyboard
 * opens while the sheet is still sliding in.
 */
export function SaveBar(props: FilledButtonProps) {
    const { bottom } = useSafeAreaInsets();
    const keyboardHeight = useKeyboardHeight();
    return (
        <View className="px-4 pt-3" style={{ paddingBottom: bottom + 12 + keyboardHeight }}>
            <FilledButton {...props} />
        </View>
    );
}
