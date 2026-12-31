import { getMaterialColors, isDynamicColorAvailable } from "@expo/ui/jetpack-compose";
import { Uniwind } from "uniwind";

import { useSetting } from "@/contexts/display-settings-context";
import { accentForValue } from "@/domain/accent";
import type { Accent } from "@/domain/accent";
import { materialSeed } from "@/domain/material-accent";
import { subscribeAppState } from "@/lib/app-state";
import { useLayoutMirror } from "@/lib/lifecycle";

import { applyMaterialScheme } from "./material-revision";
import { MATERIAL_ROLES } from "./material-roles";
import type { MaterialRoleColors } from "./material-roles";
import { hexFromRgba, materialVariables } from "./material-scheme";
import type { MaterialTheme } from "./material-scheme";
import { useFadedWrite } from "./screen-fade";

const THEMES: readonly MaterialTheme[] = ["light", "dark"];

function composeScheme(theme: MaterialTheme, seedColor: string | undefined): MaterialRoleColors {
    const palette = getMaterialColors({ scheme: theme, seedColor });
    // SAFETY: `fromEntries` loses the key union; one entry per role.
    return Object.fromEntries(MATERIAL_ROLES.map((role) => [role, hexFromRgba(palette[role])])) as MaterialRoleColors;
}

function applyScheme(seedColor: string | undefined): void {
    const schemes = THEMES.map((theme) => ({ colors: composeScheme(theme, seedColor), theme }));
    applyMaterialScheme(JSON.stringify(schemes.map((scheme) => scheme.colors)), seedColor, () => {
        for (const scheme of schemes) {
            Uniwind.updateCSSVariables(scheme.theme, materialVariables(scheme.colors, scheme.theme));
        }
    });
}

/** Reads Compose's own scheme and writes both themes; re-reads on foreground, where a wallpaper change lands. */
export function useAccent(): Accent {
    const value = useSetting("accentColor");
    const seedColor = materialSeed(value, isDynamicColorAvailable);

    useFadedWrite(seedColor, applyScheme);
    useLayoutMirror([seedColor], () =>
        subscribeAppState((state) => {
            if (state === "active") {
                applyScheme(seedColor);
            }
        })
    );

    return accentForValue(value);
}
