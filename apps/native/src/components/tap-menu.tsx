import { MenuView } from "@expo/ui/community/menu";
import type { ReactNode } from "react";
import type { AccessibilityValue } from "react-native";
import { View } from "react-native";

import type { ActionMenuItem } from "./action-menu";

interface TapMenuProps {
    accessibilityLabel: string;
    accessibilityValue?: AccessibilityValue;
    children: ReactNode;
    items: readonly ActionMenuItem[];
    testID?: string;
}

export function TapMenu({ accessibilityLabel, accessibilityValue, children, items, testID }: TapMenuProps) {
    return (
        <MenuView
            actions={items.map((item) => ({
                id: item.id,
                image: item.icon,
                state: item.state,
                title: item.label,
            }))}
            onPressAction={({ nativeEvent }) => items.find((item) => item.id === nativeEvent.event)?.onPress()}
            shouldOpenOnLongPress={false}
        >
            <View
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                accessibilityValue={accessibilityValue}
                accessible
                pointerEvents="none"
                testID={testID}
            >
                {children}
            </View>
        </MenuView>
    );
}
