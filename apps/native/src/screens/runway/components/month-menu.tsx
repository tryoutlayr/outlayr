import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { View } from "react-native";

import { ActionMenu } from "@/components/action-menu";
import type { ActionMenuItem } from "@/components/action-menu";
import { Text } from "@/components/text";
import { useColors } from "@/theme/use-colors";

export interface MonthMenuProps {
    accessibilityLabel: string;
    items: readonly ActionMenuItem[];
    label: string;
    testID?: string;
}

export function MonthMenu({ accessibilityLabel, label, items, testID }: MonthMenuProps) {
    const colors = useColors();
    return (
        <ActionMenu items={items} press="tap">
            <View
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                className="flex-row items-center gap-1"
                testID={testID}
            >
                <Text className="font-sans-medium text-body text-foreground">{label}</Text>
                <HugeiconsIcon color={colors.muted} icon={ArrowDown01Icon} size={14} strokeWidth={2} />
            </View>
        </ActionMenu>
    );
}
