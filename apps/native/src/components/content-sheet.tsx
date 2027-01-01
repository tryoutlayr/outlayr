import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext } from "react";
import type { ReactNode } from "react";
import { Platform, ScrollView, View } from "react-native";

import { CloseToolbar } from "@/components/close-toolbar";
import { SheetHeader } from "@/components/sheet-header";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useSheetRoom } from "@/components/use-sheet-room";

interface ContentSheetProps {
    children: ReactNode;
    /** Stays in view under content taller than the sheet. */
    footer?: ReactNode;
    title: string;
}

/**
 * The body of a `contentSheet` route. `fitToContents` measures it, so nothing here takes `flex-1`. The scroll view
 * grows with its content and only scrolls once that passes the tallest sheet, as a long profile form or list can.
 */
export function ContentSheet({ children, footer, title }: ContentSheetProps) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(28);
    const room = useSheetRoom();
    return (
        <View collapsable={false} style={{ maxHeight: room }}>
            <SheetHeader title={title} />
            <CloseToolbar placement="left" />
            {/* Also keeps the list off the first-child chain, where react-native-screens stretches it to the sheet. */}
            <View collapsable={false} style={{ height: Platform.OS === "ios" ? headerHeight : 0 }} />
            <ScrollView
                automaticallyAdjustKeyboardInsets
                contentContainerClassName="gap-4"
                contentContainerStyle={{
                    paddingBottom: footer ? 16 : sheetBottom,
                    paddingHorizontal: 20,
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
