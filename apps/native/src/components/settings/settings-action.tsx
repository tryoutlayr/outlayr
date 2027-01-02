import { BusyText } from "@/components/busy-text";
import { PressScale } from "@/components/press-scale";
import { SwapLabel } from "@/components/swap-label";
import { Text } from "@/components/text";
import { useColors } from "@/theme/use-colors";

const DISABLED_OPACITY = 0.4;

export interface SettingsActionProps {
    busy: boolean;
    busyLabel: string;
    /** Dimmed too, unless it is inert because it is the one busy. */
    disabled: boolean;
    label: string;
    onPress: () => void;
}

export function SettingsAction({ busy, busyLabel, disabled, label, onPress }: SettingsActionProps) {
    const colors = useColors();
    return (
        <PressScale
            accessibilityRole="button"
            className="bg-foreground min-h-14 items-center justify-center rounded-[28px] px-5 py-3"
            disabled={disabled}
            onPress={onPress}
            restOpacity={disabled && !busy ? DISABLED_OPACITY : 1}
        >
            <SwapLabel swapKey={busy}>
                {busy ? (
                    <BusyText className="font-sans-semibold text-callout text-center" color={colors.background}>
                        {busyLabel}
                    </BusyText>
                ) : (
                    <Text className="font-sans-semibold text-background text-callout text-center">{label}</Text>
                )}
            </SwapLabel>
        </PressScale>
    );
}
