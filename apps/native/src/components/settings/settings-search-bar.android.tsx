import { Stack, useFocusEffect } from "expo-router";
import { useState } from "react";
import { BackHandler } from "react-native";

import { useMaterialColors } from "@/theme/use-material-colors";

import { KeyboardRoom } from "./keyboard-room";
import type { SettingsSearchBar as SettingsSearchBarBase } from "./settings-search-bar";

export type { SettingsSearchBarProps } from "./settings-search-bar";

/** On Android `barTintColor` paints the plate and drops the underline; `tintColor` does nothing. */
export const SettingsSearchBar: typeof SettingsSearchBarBase = ({
    autoCapitalize,
    onChangeText,
    onClear,
    onOpenChange,
    placeholder,
    ref,
}) => {
    const m3 = useMaterialColors();
    const [open, setOpenState] = useState(false);
    const setOpen = (next: boolean) => {
        setOpenState(next);
        onOpenChange?.(next);
    };
    // A tab root has no back button for the search view to take over, so Back would leave the tab instead.
    useFocusEffect(() => {
        if (!open) {
            return;
        }
        const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
            ref?.current?.cancelSearch();
            setOpen(false);
            onClear();
            return true;
        });
        return () => subscription.remove();
    });
    return (
        <>
            <Stack.SearchBar
                autoCapitalize={autoCapitalize}
                barTintColor={m3.surface}
                // Its own Back clears the text and opens the keyboard again instead of closing the search.
                disableBackButtonOverride
                headerIconColor={m3.onSurfaceVariant}
                hintTextColor={m3.onSurfaceVariant}
                onChangeText={(event) => onChangeText(event.nativeEvent.text)}
                onClose={() => {
                    setOpen(false);
                    onClear();
                }}
                onOpen={() => setOpen(true)}
                placeholder={placeholder}
                ref={ref}
                shouldShowHintSearchIcon={false}
                textColor={m3.onSurface}
            />
            <KeyboardRoom surface={m3.surface} />
        </>
    );
};
