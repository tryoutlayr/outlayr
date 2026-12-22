import { Switch } from "@expo/ui/jetpack-compose";
import { Pressable, View } from "react-native";

import { MaterialHost } from "@/components/material-host";

import type { RunwaySwitchProps } from "./runway-switch";

export type { RunwaySwitchProps } from "./runway-switch";

export function RunwaySwitch({ accessibilityLabel, onValueChange, testID, value }: RunwaySwitchProps) {
    return (
        <Pressable
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="switch"
            accessibilityState={{ checked: value }}
            hitSlop={8}
            onPress={() => onValueChange(!value)}
            testID={testID}
        >
            <View importantForAccessibility="no-hide-descendants">
                <MaterialHost matchContents>
                    <Switch value={value} />
                </MaterialHost>
            </View>
        </Pressable>
    );
}
