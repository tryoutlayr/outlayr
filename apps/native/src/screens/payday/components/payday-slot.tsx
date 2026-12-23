import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import type { ActionMenuItem } from "@/components/action-menu";
import { SentenceValue } from "@/components/sentence/sentence-value";
import { TapMenu } from "@/components/tap-menu";

const noop = () => undefined;

interface PaydaySlotProps {
    accessibilityLabel: string;
    items: readonly ActionMenuItem[];
    label: string;
    testID: string;
}

export function PaydaySlot({ accessibilityLabel, items, label, testID }: PaydaySlotProps) {
    const [size, setSize] = useState({ height: 0, width: 0 });
    const value = <SentenceValue accessibilityLabel={accessibilityLabel} onPress={noop} value={label} />;
    if (Platform.OS === "android") {
        return (
            <TapMenu
                accessibilityLabel={accessibilityLabel}
                accessibilityValue={{ text: label }}
                items={items}
                testID={testID}
            >
                {value}
            </TapMenu>
        );
    }
    // A SwiftUI menu has no text baseline, so a word inside one rides above the sentence. It lies over the word.
    return (
        <View
            onLayout={({ nativeEvent: { layout } }) => {
                if (layout.height !== size.height || layout.width !== size.width) {
                    setSize({ height: layout.height, width: layout.width });
                }
            }}
        >
            <View accessibilityElementsHidden pointerEvents="none">
                {value}
            </View>
            <View style={styles.menu}>
                <TapMenu accessibilityLabel={accessibilityLabel} items={items}>
                    <View
                        accessibilityLabel={accessibilityLabel}
                        accessibilityRole="button"
                        accessibilityValue={{ text: label }}
                        accessible
                        style={size}
                        testID={testID}
                    />
                </TapMenu>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    menu: { left: 0, position: "absolute", top: 0 },
});
