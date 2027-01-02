import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { useAreaColors, useDarkArea } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

import { useStatusBarInView } from "./use-status-bar-in-view";

export interface AreaChromeProps {
    area: SettingsArea;
    /** Whether the area is still behind the clock, and behind the title. The page's cards run under both later. */
    behindClock: boolean;
    behindTitle: boolean;
    /**
     * UIKit's blur at the top, which would wash the area out behind a white title. The native screen applies a change
     * once and to the scroll view it finds then, so hide it only after that view has reported a scroll.
     */
    edgeEffect: "automatic" | "hidden";
}

/** The header is the system's own over the area. Only a title the area would hide changes colour. */
export function AreaChrome({ area, behindClock, behindTitle, edgeEffect }: AreaChromeProps) {
    const { ink } = useAreaColors(area);
    const { foreground } = useColors();
    const dark = useDarkArea(area);
    // A page pushed on top keeps this one mounted, and would inherit its white clock.
    const inView = useStatusBarInView();
    return (
        <>
            <Stack.Screen
                options={{
                    headerTitleStyle: { color: dark && behindTitle ? ink : foreground },
                    scrollEdgeEffects: { top: edgeEffect },
                }}
            />
            {dark && behindClock && inView ? <StatusBar style="light" /> : null}
        </>
    );
}
