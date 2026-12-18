import { Button } from "panelui-native/components/button";
import { useReducedMotion } from "react-native-reanimated";

import { BusyText } from "@/components/busy-text";
import { SwapLabel } from "@/components/swap-label";
import { Text } from "@/components/text";
import { useColors } from "@/theme/use-colors";

export interface PaywallCtaProps {
    busy: boolean;
    busyLabel: string;
    disabled: boolean;
    label: string;
    onPress: () => void;
    testID?: string;
}

export function PaywallCta({ busy, busyLabel, disabled, label, onPress, testID }: PaywallCtaProps) {
    const colors = useColors();
    const reduced = useReducedMotion();
    return (
        <Button
            accessibilityLabel={busy ? busyLabel : label}
            className="rounded-full"
            disabled={disabled}
            fullWidth
            onPress={onPress}
            pressScale={reduced ? 1 : undefined}
            size="md"
            testID={testID}
            variant="primary"
        >
            <SwapLabel swapKey={busy ? "busy" : label}>
                {busy ? (
                    <BusyText className="text-[16px] font-medium" color={colors.primaryForeground}>
                        {busyLabel}
                    </BusyText>
                ) : (
                    <Text className="text-primary-foreground text-[16px] font-medium">{label}</Text>
                )}
            </SwapLabel>
        </Button>
    );
}
