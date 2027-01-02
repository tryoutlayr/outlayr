import { BottomSheet } from "panelui-native/components/bottom-sheet";
import type { ReactNode } from "react";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { NativeSheetContent } from "@/components/native-sheet-content";
import { useSheetInsets } from "@/components/use-sheet-insets";
import { useColors } from "@/theme/use-colors";

// Native sheets report programmatic closes too. Locking the app must not answer the prompt.
export function PromptSheet({
    children,
    className,
    onDismiss,
    open,
}: {
    readonly children: ReactNode;
    readonly className?: string;
    readonly onDismiss: () => void;
    readonly open: boolean;
}) {
    const colors = useColors();
    const sheetInsets = useSheetInsets();

    return (
        <BottomSheet
            native
            nativeBackground={colors.background}
            onOpenChange={(next) => {
                if (!next && open) {
                    onDismiss();
                }
            }}
            open={open}
        >
            <SafeAreaInsetsContext.Provider value={sheetInsets}>
                <NativeSheetContent className={className}>{children}</NativeSheetContent>
            </SafeAreaInsetsContext.Provider>
        </BottomSheet>
    );
}
