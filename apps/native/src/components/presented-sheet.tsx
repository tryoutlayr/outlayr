import { BottomSheetModal, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { useState } from "react";
import type { ReactNode, Ref } from "react";

import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useSheetSurface } from "@/hooks/use-sheet-surface";

// A dismissed draft must not be what the next presentation opens on.
export function usePresentedSheet() {
    const backgroundColor = useSheetSurface();
    const [presentation, setPresentation] = useState(0);
    const paddingBottom = useSheetBottomPadding(28);
    const onDismiss = () => setPresentation((count) => count + 1);
    return { presentation, sheet: { backgroundColor, onDismiss, paddingBottom } };
}

export function PresentedSheet({
    backgroundColor,
    children,
    onDismiss,
    paddingBottom,
    paddingTop,
    ref,
}: ReturnType<typeof usePresentedSheet>["sheet"] & {
    children: ReactNode;
    paddingTop?: number;
    ref?: Ref<BottomSheetModal>;
}) {
    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor }}
            enableDynamicSizing
            enablePanDownToClose
            onDismiss={onDismiss}
            ref={ref}
        >
            {/* Dynamic sizing needs a root that does not flex. */}
            <SheetGestureRoot style={{}}>
                <BottomSheetView style={paddingTop === undefined ? { paddingBottom } : { paddingBottom, paddingTop }}>
                    {children}
                </BottomSheetView>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}
