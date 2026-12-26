import { View } from "react-native";

import { BusyText } from "@/components/busy-text";
import { PressScale } from "@/components/press-scale";
import { SwapLabel } from "@/components/swap-label";
import { Text } from "@/components/text";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

export interface FilledButtonProps {
    busy?: boolean;
    /** Names the work; without it a busy button only goes inert, which suits a local save. */
    busyLabel?: string;
    /** Dimmed too, unless it is inert because it is the one busy. */
    disabled?: boolean;
    label: string;
    onPress: () => void;
    testID?: string;
}

const DISABLED_OPACITY = 0.38;

// Android only, but a plain filename so several `.android.tsx` siblings can share it.
export function FilledButton({ busy = false, busyLabel, disabled = false, label, onPress, testID }: FilledButtonProps) {
    const m3 = useMaterialColors();
    const status = busy ? busyLabel : undefined;
    return (
        <PressScale
            accessibilityRole="button"
            accessibilityState={{ busy, disabled }}
            android_ripple={{ color: withAlpha(m3.onPrimary, 0.12) }}
            className="bg-m3-primary min-h-14 justify-center overflow-hidden rounded-[28px] px-6 py-3"
            disabled={disabled}
            onPress={onPress}
            restOpacity={disabled && !busy ? DISABLED_OPACITY : 1}
            testID={testID}
        >
            <SwapLabel swapKey={status !== undefined}>
                {status === undefined ? (
                    // Full width: in a box that hugs it, Android rounding can wrap the last word out of view.
                    <Text className="font-sans-medium text-body text-m3-on-primary text-center">{label}</Text>
                ) : (
                    <View className="items-center">
                        <BusyText className="font-sans-medium text-body" color={m3.onPrimary}>
                            {status}
                        </BusyText>
                    </View>
                )}
            </SwapLabel>
        </PressScale>
    );
}
