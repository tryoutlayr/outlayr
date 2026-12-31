import { View } from "react-native";

import { SheetSearchBar } from "@/components/settings/sheet-search-bar";

import type { PaneSearch as PaneSearchBase } from "./pane-search";

export type { PaneSearchProps } from "./pane-search";

export const PaneSearch: typeof PaneSearchBase = ({ autoCapitalize, children, onChangeText, placeholder, value }) => (
    <View className="flex-1">
        <View className="px-5 pt-3 pb-2">
            <SheetSearchBar
                autoCapitalize={autoCapitalize}
                onChangeText={onChangeText}
                placeholder={placeholder}
                value={value}
            />
        </View>
        {children}
    </View>
);
