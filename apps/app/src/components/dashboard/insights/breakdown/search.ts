import * as Schema from "effect/Schema";

import { Param } from "@/components/dashboard/search-params";
import type { Period } from "@/lib/dashboard-series-period";

import { DIMENSIONS, METRICS } from "./options";
import type { Dimension, Metric } from "./options";

const Search = Schema.Struct({
    by: Schema.optional(Param),
    column: Schema.optional(Param),
    selected: Schema.optional(Param),
    show: Schema.optional(Param),
    tag: Schema.optional(Param),
});

export const breakdownSearch = Schema.toStandardSchemaV1(Search);

export type BreakdownSearch = typeof Search.Type;

const oneOf = <const Value extends string>(values: readonly Value[], value: string | undefined) =>
    values.find((each) => each === value);

export interface BreakdownView {
    column: string | null;
    dimension: Dimension;
    metric: Metric;
    selected: string | null;
    tag: string | null;
}

/** The page's own params as the model reads them, anything malformed falling back to the default. */
export const viewOf = (search: BreakdownSearch): BreakdownView => ({
    column: search.column ?? null,
    dimension: oneOf(DIMENSIONS, search.by) ?? "category",
    metric: oneOf(METRICS, search.show) ?? "spent",
    selected: search.selected ?? null,
    tag: search.tag ?? null,
});

export const selectionSpan = (columns: readonly Period[], key: string | null, span: Period) =>
    columns.find((column) => column.key === key) ?? columns.at(-1) ?? span;

/** The page's own params, plus the category that lives with the other dashboard filters. */
export type ViewPatch = { [Key in keyof BreakdownSearch]?: string | null } & { category?: string | null };

export const patched = (prev: BreakdownSearch, patch: ViewPatch): BreakdownSearch => {
    // Links saved before the pivot replaced the comparison still carry its basis, which nothing reads now.
    const next: Record<string, string | undefined> = Object.fromEntries(
        Object.entries(prev).filter(([key]) => key !== "compare")
    );
    for (const [key, value] of Object.entries(patch)) {
        if (
            key === "column" ||
            key === "by" ||
            key === "selected" ||
            key === "show" ||
            key === "tag" ||
            key === "category"
        ) {
            next[key] = value ?? undefined;
        }
    }
    if (patch.selected === null) {
        next.column = undefined;
    }
    return next;
};
