import type { MenuAction } from "@expo/ui/community/menu";
import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { View } from "react-native";

import { MaterialMenu } from "@/components/material-menu";
import { Text } from "@/components/text";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { MonthMenuProps } from "./month-menu";

export type { MonthMenuProps } from "./month-menu";

export function MonthMenu({ accessibilityLabel, label, items, testID }: MonthMenuProps) {
    const m3 = useMaterialColors();
    const actions: MenuAction[] = items.map((item) => ({
        id: item.id,
        state: item.state,
        title: item.label,
    }));
    return (
        <MaterialMenu
            accessibilityLabel={accessibilityLabel}
            actions={actions}
            onPressAction={(id) => items.find((item) => item.id === id)?.onPress()}
            renderTrigger={({ pressed }) => (
                <View
                    importantForAccessibility="no-hide-descendants"
                    pointerEvents="none"
                    style={{ alignItems: "center", flexDirection: "row", gap: 4, opacity: pressed ? 0.6 : 1 }}
                >
                    <Text className="font-sans-medium text-body" style={{ color: m3.onSurface }}>
                        {label}
                    </Text>
                    <HugeiconsIcon color={m3.onSurfaceVariant} icon={ArrowDown01Icon} size={14} strokeWidth={2} />
                </View>
            )}
            testID={testID}
        />
    );
}
