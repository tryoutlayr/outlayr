import { Switch } from "react-native";

import { useColors } from "@/theme/use-colors";

export interface RunwaySwitchProps {
    accessibilityLabel: string;
    onValueChange: (next: boolean) => void;
    testID?: string;
    value: boolean;
}

export function RunwaySwitch({ accessibilityLabel, onValueChange, testID, value }: RunwaySwitchProps) {
    const colors = useColors();
    return (
        <Switch
            accessibilityLabel={accessibilityLabel}
            onValueChange={onValueChange}
            testID={testID}
            trackColor={{ false: colors.subtle, true: colors.tint }}
            value={value}
        />
    );
}
