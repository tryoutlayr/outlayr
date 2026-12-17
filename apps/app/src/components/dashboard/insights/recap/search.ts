import * as Schema from "effect/Schema";

import { Param } from "@/components/dashboard/search-params";

const Search = Schema.Struct({
    offer: Schema.optional(Param),
    selected: Schema.optional(Param),
});

export const recapSearch = Schema.toStandardSchemaV1(Search);

export type RecapSearch = typeof Search.Type;

/** The row opens the recap with the offer footer; any value in the address means it was asked for. */
export const offerAsked = (search: RecapSearch) => search.offer !== undefined;

export type RecapSelection = { day: string; kind: "day" } | { categoryId: string; kind: "category" };

const DAY_PREFIX = "day:";
const CATEGORY_PREFIX = "category:";

export const parseSelection = (raw: string | null | undefined): RecapSelection | null => {
    if (raw === null || raw === undefined || raw === "") {
        return null;
    }
    if (raw.startsWith(DAY_PREFIX)) {
        return { day: raw.slice(DAY_PREFIX.length), kind: "day" };
    }
    if (raw.startsWith(CATEGORY_PREFIX)) {
        return { categoryId: raw.slice(CATEGORY_PREFIX.length), kind: "category" };
    }
    return { categoryId: raw, kind: "category" };
};

export const selectionParam = (selection: RecapSelection | null): string | null => {
    if (selection === null) {
        return null;
    }
    return selection.kind === "day" ? `${DAY_PREFIX}${selection.day}` : `${CATEGORY_PREFIX}${selection.categoryId}`;
};

export interface RecapPatch {
    selected?: string | null;
}

export const patched = (prev: RecapSearch, patch: RecapPatch): RecapSearch => {
    const next: Record<string, string | undefined> = Object.fromEntries(Object.entries(prev));
    if (patch.selected !== undefined) {
        next.selected = patch.selected ?? undefined;
    }
    return next;
};
