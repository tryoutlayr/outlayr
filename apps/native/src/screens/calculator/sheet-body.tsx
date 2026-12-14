import { HeaderHeightContext } from "expo-router/react-navigation";
import { use } from "react";
import type { ReactNode } from "react";
import { Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { SheetHeader } from "@/components/sheet-header";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";

/**
 * `fitToContents` measures the body, so nothing here takes `flex-1`. The scroll view grows with its content and only
 * scrolls once that passes the tallest sheet, as a long profile form or list can.
 */
export function CalculatorSheet({ children, title }: { children: ReactNode; title: string }) {
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(28);
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    return (
        <View className="ios:bg-background">
            <SheetHeader title={title} />
            <CloseToolbar placement="right" />
            <ScrollView
                automaticallyAdjustKeyboardInsets
                contentContainerClassName="gap-4"
                contentContainerStyle={{
                    paddingBottom: sheetBottom,
                    paddingHorizontal: 20,
                    paddingTop: Platform.OS === "ios" ? headerHeight : 0,
                }}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                style={{
                    maxHeight:
                        height - insets.top - SHEET_CARD_GAP - (Platform.OS === "android" ? SHEET_HEADER_HEIGHT : 0),
                }}
            >
                {children}
            </ScrollView>
        </View>
    );
}
