import { Host } from "@expo/ui/jetpack-compose";

import { useAppliedScheme } from "@/theme/material-revision";
import { useIsDark } from "@/theme/use-is-dark";

import type { MaterialHostProps } from "./material-host";

export type { MaterialHostProps } from "./material-host";

/**
 * The app's resolved scheme, seeded like `use-accent.android.ts` so Compose and RN start from one scheme.
 * Keyed on the scheme revision: Compose reads the wallpaper palette only while composing, so without the
 * remount the controls keep the old colours until restart.
 */
export function MaterialHost(props: MaterialHostProps) {
    const isDark = useIsDark();
    const { revision, seedColor } = useAppliedScheme();

    return <Host key={revision} {...props} colorScheme={isDark ? "dark" : "light"} seedColor={seedColor} />;
}
