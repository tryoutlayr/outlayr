import * as Schema from "effect/Schema";

import { Param } from "@/components/dashboard/search-params";

import { MEASURES } from "./options";
import type { Measure } from "./options";

const Search = Schema.Struct({
    measure: Schema.optional(Param),
    selected: Schema.optional(Param),
});

export const yearSearch = Schema.toStandardSchemaV1(Search);

export type YearSearch = typeof Search.Type;

export interface YearView {
    measure: Measure;
    selected: string | null;
}

export const measureOf = (value: string | undefined): Measure | null =>
    MEASURES.find((measure) => measure === value) ?? null;

/** The page's own params, anything malformed falling back to the default. */
export const viewOf = (search: YearSearch): YearView => ({
    measure: measureOf(search.measure) ?? "kept",
    selected: search.selected ?? null,
});

export interface YearPatch {
    measure?: Measure | null;
    selected?: string | null;
}

export const patched = (prev: YearSearch, patch: YearPatch): YearSearch => {
    const next: Record<string, string | undefined> = Object.fromEntries(Object.entries(prev));
    for (const [key, value] of Object.entries(patch)) {
        if (key === "measure" || key === "selected") {
            next[key] = value ?? undefined;
        }
    }
    return next;
};
