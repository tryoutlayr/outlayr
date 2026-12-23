import { View } from "react-native";

import { MaterialMenu } from "./material-menu";
import type { TapMenu as TapMenuBase } from "./tap-menu";

export const TapMenu: typeof TapMenuBase = ({ accessibilityLabel, accessibilityValue, children, items, testID }) => (
    <MaterialMenu
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={accessibilityValue}
        actions={items.map((item) => ({ id: item.id, state: item.state, title: item.label }))}
        onPressAction={(id) => items.find((item) => item.id === id)?.onPress()}
        testID={testID}
        renderTrigger={({ pressed }) => (
            <View
                importantForAccessibility="no-hide-descendants"
                pointerEvents="none"
                style={{ opacity: pressed ? 0.6 : 1 }}
            >
                {children}
            </View>
        )}
    />
);
