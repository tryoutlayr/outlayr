import type { NativeStackNavigationOptions } from "expo-router";

import { isPad } from "@/lib/is-pad";
import { LARGE_ONLY } from "@/lib/sheet-detents";

type Options = NativeStackNavigationOptions;

/**
 * `options` rather than `<Stack.Header>` children: a layout matches those by element type, so they can't vary per
 * platform. `stack-chrome.test.tsx` holds this iOS file to exactly what those children produced.
 */
export interface StackChrome {
    titled: (title: string) => Options;
    pushed: Options;
    /**
     * `pinned`: a button sits at its foot. Android lays a sheet out at its tallest detent, which puts that button off
     * screen at rest, so there it gets `detent` alone and its content scrolls with `nestedScrollEnabled`.
     */
    sheet: (sheet: { title: string; detent: number; pinned?: boolean }) => Options;
    /** A sheet with Save at its foot. Android lays a sheet out at its tallest, so there it opens at full height. */
    editor: (sheet: { title: string; detent: number }) => Options;
    /** iOS sets the detents from inside the sheet (`useRestingSheet`); Android reads them only at creation. */
    entrySheet: Options;
    pickerSheet: (sheet: { title: string; detent: number }) => Options;
    /** iOS rests it undimmed so the editor's identity can fly up into it; Android dims it instead. */
    identityPicker: (sheet: { title: string; detent: number }) => Options;
    modal: (title: string) => Options;
    /** The screen sizes it to its content on iOS; Android keeps the modal dialog and its app bar. */
    fitSheet: (title: string) => Options;
    /** A form sheet measured by its content on both platforms, so its screen writes no `flex-1` body. */
    contentSheet: (title: string) => Options;
    bareModal: Options;
    /** Covers the status bar, for `FirstRun` screens that pad for it. An iPhone card would leave that room empty. */
    fullModal: Options;
    search: (title: string) => Options;
    paywall: Options;
    /** `minimal` drops the back title, which would otherwise read the cover's title from behind it. */
    firstRunStep: Options;
    headless: Options;
    /** Laid under a page's own options when a tile opened it (`TileLink`), so a sheet stays one. iOS adds nothing. */
    tilePage: Options;
}

const TRANSPARENT_HEADER = { headerTransparent: true } as const;
const MINIMAL_BACK = { headerBackButtonDisplayMode: "minimal" } as const;

const pickerSheet: StackChrome["pickerSheet"] = ({ title, detent }) => ({
    ...TRANSPARENT_HEADER,
    presentation: "formSheet",
    sheetAllowedDetents: [detent, 1],
    sheetCornerRadius: 40,
    sheetGrabberVisible: true,
    title,
});

const fitSheet = (title: string): Options => ({
    ...TRANSPARENT_HEADER,
    ...MINIMAL_BACK,
    presentation: "formSheet",
    sheetAllowedDetents: LARGE_ONLY,
    title,
});

const modal = (title: string): Options => ({ ...TRANSPARENT_HEADER, ...MINIMAL_BACK, presentation: "modal", title });

const sheet: StackChrome["sheet"] = ({ title, detent }) => ({
    ...TRANSPARENT_HEADER,
    ...MINIMAL_BACK,
    presentation: "formSheet",
    sheetAllowedDetents: [detent, 1],
    sheetGrabberVisible: true,
    title,
});

const CHROME: StackChrome = {
    bareModal: { headerShown: false, presentation: "modal" },
    editor: sheet,
    contentSheet: (title) => ({
        ...TRANSPARENT_HEADER,
        presentation: "formSheet",
        // UIKit's `automatic` edge draws a band and divider under these titles; soft keeps them legible over
        // scrolled content.
        scrollEdgeEffects: { top: "soft" },
        sheetAllowedDetents: "fitToContents",
        sheetGrabberVisible: true,
        title,
    }),
    entrySheet: { ...TRANSPARENT_HEADER, presentation: "formSheet", title: "" },
    fitSheet,
    firstRunStep: {
        animation: "fade",
        animationDuration: 120,
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        headerTransparent: true,
        title: "",
    },
    fullModal: { headerShown: false, presentation: "fullScreenModal" },
    headless: { headerShown: false },
    identityPicker: (picker) => ({ ...pickerSheet(picker), sheetLargestUndimmedDetentIndex: 0 }),
    // iPad gives a modal a whole page; a form sheet is the smaller card.
    modal: isPad ? fitSheet : modal,
    paywall: { ...TRANSPARENT_HEADER, presentation: "modal", sheetGrabberVisible: true, title: "" },
    pickerSheet,
    pushed: MINIMAL_BACK,
    search: (title) => ({ ...TRANSPARENT_HEADER, presentation: "modal", sheetGrabberVisible: true, title }),
    sheet,
    tilePage: {},
    titled: (title) => ({ ...TRANSPARENT_HEADER, ...MINIMAL_BACK, title }),
};

export function useStackChrome(): StackChrome {
    return CHROME;
}
