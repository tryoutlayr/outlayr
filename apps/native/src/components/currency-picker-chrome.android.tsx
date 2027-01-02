import { View } from "react-native";

import type {
    CURRENCY_PICKER_SHEET as CurrencyPickerSheetBase,
    CurrencyPickerChrome as CurrencyPickerChromeBase,
} from "./currency-picker-chrome";
import { SheetSearchBar } from "./settings/sheet-search-bar";
import { SheetHeader } from "./sheet-header";

export type { CurrencyPickerChromeProps } from "./currency-picker-chrome";

/** `SheetHeader` draws the handle. Full height only: at half, the keyboard covers every result and half the search. */
export const CURRENCY_PICKER_SHEET: typeof CurrencyPickerSheetBase = { handleComponent: null, snapPoints: ["100%"] };

export const CurrencyPickerChrome: typeof CurrencyPickerChromeBase = ({
    children,
    onChangeText,
    onClose,
    placeholder,
    style,
    title,
    value,
}) => (
    <View className="bg-m3-surface-container-low flex-1" style={style}>
        <SheetHeader onClose={onClose} title={title} />
        <View className="px-5 pb-2">
            <SheetSearchBar onChangeText={onChangeText} placeholder={placeholder} value={value} />
        </View>
        {children}
    </View>
);
