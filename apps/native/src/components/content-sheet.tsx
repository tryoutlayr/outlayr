import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext } from "react";
import type { ReactNode } from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { SheetHeader } from "@/components/sheet-header";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";

interface ContentSheetProps {
    children: ReactNode;
    closePlacement: "left" | "right";
    /** Stays in view under content taller than the sheet. */
    footer?: ReactNode;
    title: string;
}

/**
 * The body of a `contentSheet` route. `fitToContents` measures it, so nothing here takes `flex-1`. The scroll view
 * grows with its content and only scrolls once that passes the tallest sheet, as a long profile form or list can.
 */
export function ContentSheet({ children, closePlacement, footer, title }: ContentSheetProps) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(28);
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    return (
        <View style={{ maxHeight: height - insets.top - SHEET_CARD_GAP }}>
            <SheetHeader title={title} />
            <CloseToolbar placement={closePlacement} />
            <ScrollView
                automaticallyAdjustKeyboardInsets
                contentContainerClassName="gap-4"
                contentContainerStyle={{
                    paddingBottom: footer ? 16 : sheetBottom,
                    paddingHorizontal: 20,
                    paddingTop: Platform.OS === "ios" ? headerHeight : 0,
                }}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                style={{ flexGrow: 0 }}
            >
                {children}
            </ScrollView>
            {footer ? (
                <View className="gap-3 px-5 pt-3" style={{ paddingBottom: sheetBottom }}>
                    {footer}
                </View>
            ) : null}
        </View>
    );
}
