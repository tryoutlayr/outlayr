import { useCSSVariable } from "uniwind";

import { AREA_CENTS_ALPHA } from "./contrast-pairs";
import type { SETTINGS_AREAS } from "./contrast-pairs";
import { withAlpha } from "./shade";
import { useIsDark } from "./use-is-dark";

export type SettingsArea = (typeof SETTINGS_AREAS)[number];

const VARIABLES = {
    account: ["--area-account", "--area-account-ink"],
    appearance: ["--area-appearance", "--area-appearance-ink"],
    automation: ["--area-automation", "--area-automation-ink"],
    data: ["--area-data", "--area-data-ink"],
    help: ["--area-help", "--area-help-ink"],
    ledger: ["--area-ledger", "--area-ledger-ink"],
    money: ["--area-money", "--area-money-ink"],
    notifications: ["--area-notifications", "--area-notifications-ink"],
    privacy: ["--area-privacy", "--area-privacy-ink"],
} satisfies Record<SettingsArea, string[]>;

export interface AreaColors {
    ground: string;
    /** Every word and drawn line on the ground. */
    ink: string;
    /** The cents of a large amount. Large text only: it clears 3:1, not 4.5:1. */
    cents: string;
}

export function useAreaColors(area: SettingsArea): AreaColors {
    // SAFETY: both names are declared as hex in every theme of `global.css`.
    const [ground, ink] = useCSSVariable(VARIABLES[area]) as [string, string];
    return { cents: withAlpha(ink, AREA_CENTS_ALPHA), ground, ink };
}

/** The areas dark enough in the light theme to swallow a black title and clock. */
const DARK_IN_LIGHT: ReadonlySet<SettingsArea> = new Set(["account", "privacy"]);

export function useDarkArea(area: SettingsArea): boolean {
    return !useIsDark() && DARK_IN_LIGHT.has(area);
}
