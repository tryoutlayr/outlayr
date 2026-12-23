import { Pressable } from "react-native";

import { Text } from "@/components/text";

export interface SheetCommitButtonProps {
    busy?: boolean;
    disabled?: boolean;
    label: string;
    onPress: () => void;
    testID?: string;
}

const DISABLED_OPACITY = 0.4;

export function SheetCommitButton({ busy = false, disabled = false, label, onPress, testID }: SheetCommitButtonProps) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy, disabled }}
            className="bg-tint min-h-12 items-center justify-center rounded-[14px] px-4 py-3 active:opacity-80"
            disabled={disabled || busy}
            onPress={onPress}
            style={disabled && !busy ? { opacity: DISABLED_OPACITY } : undefined}
            testID={testID}
        >
            <Text className="font-sans-semibold text-accent-foreground text-body text-center">{label}</Text>
        </Pressable>
    );
}
