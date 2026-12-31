import { Stack, useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { useAreaColors, useDarkArea } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

export interface AreaChromeProps {
    area: SettingsArea;
    /**
     * UIKit's blur at the top, which would wash the area out behind a white title. The native screen applies a change
     * once and to the scroll view it finds then, so hide it only after that view has reported a scroll.
     */
    edgeEffect: "automatic" | "hidden";
    /** False once the area has scrolled away and the page's cards run under the title. */
    overArea: boolean;
}

/** The header is the system's own over the area. Only a title the area would hide changes colour. */
export function AreaChrome({ area, edgeEffect, overArea }: AreaChromeProps) {
    const { ink } = useAreaColors(area);
    const { foreground } = useColors();
    const lightTitle = useDarkArea(area) && overArea;
    // A page pushed on top keeps this one mounted, and would inherit its white clock.
    const focused = useIsFocused();
    return (
        <>
            <Stack.Screen
                options={{
                    headerTitleStyle: { color: lightTitle ? ink : foreground },
                    scrollEdgeEffects: { top: edgeEffect },
                }}
            />
            {lightTitle && focused ? <StatusBar style="light" /> : null}
        </>
    );
}
