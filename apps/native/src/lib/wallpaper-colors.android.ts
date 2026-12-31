import { getMaterialColors } from "@expo/ui/jetpack-compose";

import type { wallpaperColors as iosWallpaperColors } from "./wallpaper-colors";

/** Unseeded, unlike `useMaterialColors`, which follows whichever accent is on. */
export const wallpaperColors: typeof iosWallpaperColors = (scheme) => {
    const { primary, primaryContainer, secondary, tertiary } = getMaterialColors({ scheme });
    return [primary, secondary, tertiary, primaryContainer];
};
