import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import type { ComponentProps, RefObject } from "react";
import type { SearchBarCommands } from "react-native-screens";

export interface SettingsSearchBarProps {
    autoCapitalize?: ComponentProps<typeof Stack.SearchBar>["autoCapitalize"];
    onChangeText: (text: string) => void;
    onClear: () => void;
    /** Whether the search is on screen, typed in or not. */
    onOpenChange?: (open: boolean) => void;
    placeholder: string;
    ref?: RefObject<SearchBarCommands | null>;
    /** On iOS, always a field under the title. An iPad otherwise makes it a button beside the title. */
    underTitle?: boolean;
    /** On iOS 26 and later the field waits behind the system's search button in the header. */
    waitsInHeader?: boolean;
}

// Earlier versions read the placement as inline, which puts a field in the header instead.
const HAS_HEADER_BUTTON = isLiquidGlassAvailable();

// The toolbar is where the tab bar floats, so the button stays in the header.
const HEADER_BUTTON = { allowToolbarIntegration: false, placement: "integratedButton" } as const;

const UNDER_TITLE = { placement: "stacked" } as const;

export function SettingsSearchBar({
    autoCapitalize,
    onChangeText,
    onClear,
    onOpenChange,
    placeholder,
    ref,
    underTitle = false,
    waitsInHeader = false,
}: SettingsSearchBarProps) {
    return (
        <Stack.SearchBar
            autoCapitalize={autoCapitalize}
            // UIKit starts a hide-on-scroll bar hidden until pulled down, so nobody would find the search.
            hideWhenScrolling={false}
            {...(underTitle && UNDER_TITLE)}
            {...(waitsInHeader && HAS_HEADER_BUTTON && HEADER_BUTTON)}
            onCancelButtonPress={() => {
                onOpenChange?.(false);
                onClear();
            }}
            onChangeText={(event) => onChangeText(event.nativeEvent.text)}
            onFocus={() => onOpenChange?.(true)}
            placeholder={placeholder}
            ref={ref}
        />
    );
}
