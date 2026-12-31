import { version } from "@ui-sdk/core/package.json";

import texts from "./web-license-texts.json";

/**
 * The shared list is read out of the iPhone app's bundle, so what only the web app ships is added here. The MIT two are
 * not installed: `components/ui` carries code from them, which keeps their notice due.
 */
export const webLicenses = [
    { license: "MIT", name: "@tanstack/charts", pod: false, text: texts.tanstackCharts, version: "1.4.0" },
    { license: "Apache-2.0", name: "@ui-sdk/core", pod: false, text: texts.uiSdk, version },
    { license: "Apache-2.0", name: "@ui-sdk/react", pod: false, text: texts.uiSdk, version },
    { license: "MIT", name: "panelui-web", pod: false, text: texts.panelUi, version: "0.22.0" },
];
