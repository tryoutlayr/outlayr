import { Box, DockedSearchBar, Icon, IconButton, Text } from "@expo/ui/jetpack-compose";
import { align, fillMaxWidth, zIndex } from "@expo/ui/jetpack-compose/modifiers";
import { useRef, useState } from "react";
import { useWindowDimensions } from "react-native";

import { MaterialHost } from "@/components/material-host";
import { toolbarDrawable } from "@/components/toolbar-icon-sources";
import { useTranslation } from "@/i18n/context";
import { WIDE_MIN_WIDTH } from "@/navigation/screen-frame";

import type { SheetSearchBar as SheetSearchBarBase } from "./sheet-search-bar";

export type { SheetSearchBarProps } from "./sheet-search-bar";

/** The width Material gives the input. A bar stretched well past it has an end that ignores taps. */
const INPUT = { maxWidth: 360, width: "100%" } as const;

/**
 * Material's own search bar. It holds its text itself and takes none from us, so clearing it means a new one, and a
 * search it opens with shows as its placeholder.
 */
export const SheetSearchBar: typeof SheetSearchBarBase = ({ onChangeText, placeholder, value }) => {
    const t = useTranslation();
    const wide = useWindowDimensions().width >= WIDE_MIN_WIDTH;
    // A ref, since two keystrokes can report before a render.
    const typed = useRef("");
    const [generation, setGeneration] = useState(0);
    return (
        <MaterialHost matchContents={{ vertical: true }} style={wide ? INPUT : undefined}>
            <Box modifiers={[fillMaxWidth()]}>
                <DockedSearchBar
                    key={generation}
                    modifiers={[fillMaxWidth()]}
                    onQueryChange={(text) => {
                        // It reports its empty text on mount, which would drop the search it opened with.
                        if (text === typed.current) {
                            return;
                        }
                        typed.current = text;
                        onChangeText(text);
                    }}
                >
                    <DockedSearchBar.Placeholder>
                        <Text>{value === "" ? placeholder : value}</Text>
                    </DockedSearchBar.Placeholder>
                    <DockedSearchBar.LeadingIcon>
                        <Icon source={toolbarDrawable("search")} />
                    </DockedSearchBar.LeadingIcon>
                </DockedSearchBar>
                {value === "" ? null : (
                    <IconButton
                        // Material's bar draws itself at 1, over whatever follows it.
                        modifiers={[align("centerEnd"), zIndex(2)]}
                        onClick={() => {
                            typed.current = "";
                            setGeneration((current) => current + 1);
                            onChangeText("");
                        }}
                    >
                        <Icon contentDescription={t("common.clearSearch")} source={toolbarDrawable("close")} />
                    </IconButton>
                )}
            </Box>
        </MaterialHost>
    );
};
