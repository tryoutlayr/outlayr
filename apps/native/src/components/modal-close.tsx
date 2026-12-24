import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Button } from "panelui-native/components/button";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/theme/use-colors";

// The route is a `modal` card that already sits under the status bar, so the window's top inset does not apply
// inside it; the side insets still do, for landscape and iPad.
const SHEET_CLOSE_INSET = 16;

export interface ModalCloseProps {
    accessibilityLabel: string;
    disabled?: boolean;
    edge?: "leading" | "trailing";
    onPress: () => void;
}

export function ModalClose({ accessibilityLabel, disabled = false, edge = "trailing", onPress }: ModalCloseProps) {
    const colors = useColors();
    const insets = useSafeAreaInsets();
    return (
        <View
            className={edge === "leading" ? "flex-row justify-start" : "flex-row justify-end"}
            style={{
                paddingLeft: SHEET_CLOSE_INSET + insets.left,
                paddingRight: SHEET_CLOSE_INSET + insets.right,
                paddingTop: SHEET_CLOSE_INSET,
            }}
        >
            {/* The native button drops its label, so the box around it speaks for it. */}
            <View
                accessibilityLabel={accessibilityLabel}
                accessibilityRole="button"
                accessibilityState={{ disabled }}
                accessible
            >
                <Button disabled={disabled} glass native onPress={onPress} size="icon" variant="secondary">
                    <HugeiconsIcon color={colors.foreground} icon={Cancel01Icon} size={18} strokeWidth={2} />
                </Button>
            </View>
        </View>
    );
}
