import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { useAreaColors, useDarkArea } from "@/theme/use-area-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { AreaChromeProps } from "./area-chrome";
import { appBarTitleStyle } from "./material-chrome";
import { useStatusBarInView } from "./use-status-bar-in-view";

export type { AreaChromeProps } from "./area-chrome";

/** The app bar is opaque here, so it takes the area's colour and keeps it while the page scrolls under. */
export function AreaChrome({ area }: AreaChromeProps) {
    const m3 = useMaterialColors();
    const { ground, ink } = useAreaColors(area);
    const lightBar = useDarkArea(area);
    // A page pushed on top keeps this one mounted, and would inherit its white clock.
    const inView = useStatusBarInView();
    return (
        <>
            <Stack.Screen
                options={{
                    headerStyle: { backgroundColor: ground },
                    headerTintColor: ink,
                    headerTitleStyle: { ...appBarTitleStyle(m3), color: ink },
                }}
            />
            {lightBar && inView ? <StatusBar style="light" /> : null}
        </>
    );
}
