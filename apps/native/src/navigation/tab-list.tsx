import { Section, Spacer } from "@expo/ui/swift-ui";
import { frame, listRowBackground, listRowSeparator, useScrollGeometryChange } from "@expo/ui/swift-ui/modifiers";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/theme/use-colors";

import { trackScroll, useBarInset, useGlassTabBar } from "./tab-bar";

/** The list's own section spacing makes up the rest of the button's height. */
const BUTTON_ROOM = 24;

/** `useTabScroll`'s collapse for a tab whose list is SwiftUI. */
export function useTabListScroll() {
    const enabled = useGlassTabBar();
    const { bottom } = useSafeAreaInsets();
    const modifier = useScrollGeometryChange(({ containerHeight, contentHeight, contentOffsetY }) => {
        "worklet";
        if (enabled) {
            trackScroll(contentOffsetY, contentHeight - containerHeight + bottom);
        }
    });
    return modifier === null ? [] : [modifier];
}

/**
 * Last in a SwiftUI list: these take no content inset, so an empty section keeps the end clear of the bar, and of the
 * add button on a screen that shows it.
 */
export function TabListClearance({ button = false }: { button?: boolean }) {
    const colors = useColors();
    const inset = useBarInset();
    return inset ? (
        <Section modifiers={[listRowBackground(colors.groupedBackground)]}>
            <Spacer
                modifiers={[frame({ height: inset.bottom + (button ? BUTTON_ROOM : 0) }), listRowSeparator("hidden")]}
            />
        </Section>
    ) : null;
}
