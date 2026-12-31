import { useRoute } from "expo-router";
import { useNavigationState } from "expo-router/react-navigation";
import { Platform } from "react-native";

import { ROOT_STACK, SUGGEST_SCREEN } from "@/lib/root-stack";

import type { StackChrome } from "./stack-chrome";

const FORM_SHEETS = [
    "contentSheet",
    "editor",
    "entrySheet",
    "identityPicker",
    "pickerSheet",
    "sheet",
] as const satisfies readonly (keyof StackChrome)[];

/** Cards on iOS that stop below the clock. Android draws them over the whole screen. */
const IOS_CARDS = [
    "bareModal",
    "fitSheet",
    "modal",
    "paywall",
    "search",
] as const satisfies readonly (keyof StackChrome)[];

const BELOW_CLOCK: ReadonlySet<string> = new Set(Platform.OS === "ios" ? [...FORM_SHEETS, ...IOS_CARDS] : FORM_SHEETS);

const SHEETS: ReadonlySet<string> = new Set([
    SUGGEST_SCREEN,
    ...ROOT_STACK.flatMap(({ screens }) =>
        screens.filter(({ chrome }) => BELOW_CLOCK.has(chrome)).map(({ name }) => name)
    ),
]);

/** Whether the clock still sits over this page: it does under a sheet, not under a page pushed on top. */
export function useStatusBarInView(): boolean {
    const { key } = useRoute();
    return useNavigationState(({ index, routes }) => {
        // The router keeps preloaded pages after `index`, where nothing is on screen yet.
        const open = routes.slice(0, index + 1);
        const own = open.findIndex((route) => route.key === key);
        return own !== -1 && open.slice(own + 1).every(({ name }) => SHEETS.has(name));
    });
}
