import { createContext, use } from "react";

import type { FoldedRow } from "@/components/dashboard/home/rows";
import type { BankInstitution } from "@/lib/linked-banks";

/** The kit names a page by a string, so the thing a page is about travels in it. */
export type Page =
    | "banks"
    | "selection"
    | "selection-account"
    | "selection-category"
    | "selection-tag"
    | "settings"
    | "theme"
    | `${"account" | "category" | "entry" | "entry-category" | "merchant"}:${string}`;

export function readPage(page: string) {
    const at = page.indexOf(":");
    return at === -1 ? { id: "", kind: page } : { id: page.slice(at + 1), kind: page.slice(0, at) };
}

/** A row Enter can run. `held` while it still answers the text before the last key. */
export interface LiveRow {
    held: boolean;
    value: string;
}

export interface Palette {
    /** The row the keyboard is on. */
    active: string | null;
    clear: () => void;
    close: () => void;
    connectBank: (institution: BankInstitution) => void;
    createRule: (picked: readonly FoldedRow[], onCreated?: () => void) => void;
    /** Closes to go to another place, which an unsaved entry can hold back. */
    leave: (go: () => void) => void;
    /** Moves the highlight. Null gives it back to the first row. */
    mark: (value: string | null) => void;
    page: string | null;
    query: string;
    /** A page tells the palette which rows it draws, before they are painted. */
    show: (page: string | null, rows: readonly LiveRow[]) => void;
}

export const PaletteContext = createContext<Palette | null>(null);

export function usePalette(): Palette {
    const palette = use(PaletteContext);
    if (palette === null) {
        throw new Error("A palette page is only drawn inside the palette");
    }
    return palette;
}
