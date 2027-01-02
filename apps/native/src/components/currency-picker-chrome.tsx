import type { BottomSheetProps } from "@expo/ui/community/bottom-sheet";
import { ignoreSafeArea, presentationDragIndicator } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";
import { ScreenStack, ScreenStackHeaderSearchBarView, ScreenStackItem, SearchBar } from "react-native-screens";

import { useTranslation } from "@/i18n/context";

import { toolbarIcon } from "./toolbar-icons";

export interface CurrencyPickerChromeProps {
    children: ReactNode;
    onChangeText: (text: string) => void;
    onClose: () => void;
    placeholder: string;
    style?: StyleProp<ViewStyle>;
    title: string;
    value: string;
}

/**
 * Without a handle the sheet drops its top padding, so the bar sits where a form sheet's does, under the grabber. The
 * list runs under the home indicator as in any sheet, and the navigation bar's own insets keep the search above it.
 */
export const CURRENCY_PICKER_SHEET: Pick<BottomSheetProps, "handleComponent" | "modifiers" | "snapPoints"> = {
    handleComponent: null,
    modifiers: [presentationDragIndicator("visible"), ignoreSafeArea({ edges: "bottom", regions: "container" })],
};

/**
 * A navigation bar inside the sheet. The picker opens from pages and from inside other sheets, where a route of its own
 * would take the sheet under it down, and only a navigation bar can hold the system's search.
 */
export function CurrencyPickerChrome({
    children,
    onChangeText,
    onClose,
    placeholder,
    style,
    title,
}: CurrencyPickerChromeProps) {
    const t = useTranslation();
    return (
        <ScreenStack style={[styles.fill, style]}>
            <ScreenStackItem
                activityState={2}
                headerConfig={{
                    backgroundColor: "transparent",
                    children: (
                        <ScreenStackHeaderSearchBarView>
                            <SearchBar
                                autoCapitalize="none"
                                hideWhenScrolling={false}
                                onCancelButtonPress={() => onChangeText("")}
                                onChangeText={(event) => onChangeText(event.nativeEvent.text)}
                                placeholder={placeholder}
                            />
                        </ScreenStackHeaderSearchBarView>
                    ),
                    headerLeftBarButtonItems: [
                        {
                            accessibilityLabel: t("common.close"),
                            icon: { name: toolbarIcon("close").xcasset, type: "xcasset" },
                            onPress: onClose,
                            type: "button",
                        },
                    ],
                    hideShadow: true,
                    title,
                    translucent: true,
                }}
                screenId="currency-picker"
                style={StyleSheet.absoluteFill}
            >
                {children}
            </ScreenStackItem>
        </ScreenStack>
    );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
