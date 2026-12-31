import { Stack, useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { useAreaColors, useDarkArea } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

export interface AreaChromeProps {
    area: SettingsArea;
    /** False once the area has scrolled away and the page's cards run under the title. */
    overArea: boolean;
}

/** The header is the system's own over the area. Only a title the area would hide changes colour. */
export function AreaChrome({ area, overArea }: AreaChromeProps) {
    const { ink } = useAreaColors(area);
    const { foreground } = useColors();
    const lightTitle = useDarkArea(area) && overArea;
    // A page pushed on top keeps this one mounted, and would inherit its white clock.
    const focused = useIsFocused();
    return (
        <>
            <Stack.Screen options={{ headerTitleStyle: { color: lightTitle ? ink : foreground } }} />
            {lightTitle && focused ? <StatusBar style="light" /> : null}
        </>
    );
}
