import texts from "./carried-license-texts.json";
import shipped from "./web-licenses.json";

/**
 * The shared list is read out of the iPhone app's bundle, so what the web app ships beyond it is added here. The three
 * below are not installed: `components/ui` carries code from them, which keeps their notice due.
 */
export const webLicenses = [
    ...shipped,
    { license: "MIT", name: "@tanstack/charts", pod: false, text: texts.tanstackCharts, version: "1.4.0" },
    { license: "MIT", name: "panelui-web", pod: false, text: texts.panelUi, version: "0.22.0" },
    { license: "MIT", name: "shadcn/ui", pod: false, text: texts.shadcn, version: "base-nova" },
];
