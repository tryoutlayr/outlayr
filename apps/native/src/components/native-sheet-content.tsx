import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { cn } from "panelui-native/utils/cn";
import type { ReactNode } from "react";

/**
 * The content of a panelui `native` sheet. Panelui lays it out at the window's width, but Material stops a sheet at
 * 640dp and centers it, which cuts off both sides on a tablet.
 */
export function NativeSheetContent({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <BottomSheet.Content className={cn("android:max-w-[640px]", className)} size="auto">
            {children}
        </BottomSheet.Content>
    );
}
