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

export function TapMenu({ children, items }: TapMenuProps) {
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
            <View pointerEvents="none">{children}</View>
        </MenuView>
    );
}
