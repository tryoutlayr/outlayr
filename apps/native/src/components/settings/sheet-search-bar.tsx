import { useRef } from "react";
import type { SearchBarCommands } from "react-native-screens";

import { useOnMount, useTimers } from "@/lib/lifecycle";

import { SettingsSearchBar } from "./settings-search-bar";
import type { SettingsSearchBarProps } from "./settings-search-bar";

export interface SheetSearchBarProps extends Pick<
    SettingsSearchBarProps,
    "autoCapitalize" | "onChangeText" | "placeholder"
> {
    value: string;
}

/** Search for a form sheet: its header's bar here, and on Android, where a sheet has no app bar, one in the content. */
export function SheetSearchBar({ autoCapitalize, onChangeText, placeholder, value }: SheetSearchBarProps) {
    const ref = useRef<SearchBarCommands>(null);
    const timers = useTimers();
    useOnMount(() => {
        if (value === "") {
            return;
        }
        // The navigator mounts the bar in a later commit, so the text it opens with has to wait for it.
        const seed = () => {
            if (ref.current === null) {
                timers.frame(seed);
                return;
            }
            ref.current.setText(value);
        };
        seed();
    });
    return (
        <SettingsSearchBar
            autoCapitalize={autoCapitalize}
            onChangeText={onChangeText}
            onClear={() => onChangeText("")}
            placeholder={placeholder}
            ref={ref}
        />
    );
}
