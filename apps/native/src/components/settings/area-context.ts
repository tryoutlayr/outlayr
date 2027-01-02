import { createContext, use } from "react";

import { useAreaColors } from "@/theme/use-area-colors";
import type { AreaColors, SettingsArea } from "@/theme/use-area-colors";

export const AreaContext = createContext<SettingsArea | null>(null);

/** The area a header or a tile is drawing on, with its colours. For anything placed inside either. */
export function useArea(): AreaColors & { area: SettingsArea } {
    const area = use(AreaContext);
    if (area === null) {
        throw new Error("useArea is for the header or art of an AreaPage or an AreaTile");
    }
    return { ...useAreaColors(area), area };
}
