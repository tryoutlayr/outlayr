import type { CSSProperties } from "react";

/** Ties a row's entry to the 16ms stagger in index.css, across six rows. */
export const IMPORT_ROW = "app-import-row";

export function importRowStyle(index: number): CSSProperties {
    // SAFETY: --i is a custom property the import row stagger reads; CSSProperties does not list it.
    return { "--i": Math.min(index, 5) } as CSSProperties;
}
