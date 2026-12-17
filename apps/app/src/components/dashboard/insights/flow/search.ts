import * as Schema from "effect/Schema";

import { Param } from "@/components/dashboard/search-params";

const Search = Schema.Struct({
    selected: Schema.optional(Param),
    view: Schema.optional(Param),
});

export const cashFlowSearch = Schema.toStandardSchemaV1(Search);

export type CashFlowSearch = typeof Search.Type;

export type FlowView = "net" | "waterfall";

export type FlowSelection =
    | { kind: "bar"; bar: "income" | "spent" | "other" }
    | { day: string; kind: "day" }
    | { categoryId: string; kind: "category" }
    | { kind: "merchant"; name: string };

export const viewOf = (search: CashFlowSearch): FlowView => (search.view === "waterfall" ? "waterfall" : "net");

const DAY_PREFIX = "day:";
const CATEGORY_PREFIX = "category:";
const MERCHANT_PREFIX = "merchant:";

export const parseSelection = (raw: string | null | undefined): FlowSelection | null => {
    if (raw === null || raw === undefined || raw === "") {
        return null;
    }
    if (raw.startsWith("bar:")) {
        const bar = raw.slice(4);
        if (bar === "income" || bar === "spent" || bar === "other") {
            return { kind: "bar", bar };
        }
    }
    if (raw.startsWith(DAY_PREFIX)) {
        return { day: raw.slice(DAY_PREFIX.length), kind: "day" };
    }
    if (raw.startsWith(MERCHANT_PREFIX)) {
        return { kind: "merchant", name: raw.slice(MERCHANT_PREFIX.length) };
    }
    if (raw.startsWith(CATEGORY_PREFIX)) {
        return { categoryId: raw.slice(CATEGORY_PREFIX.length), kind: "category" };
    }
    // Links made before the category prefix carried the bare category id.
    return { categoryId: raw, kind: "category" };
};

export const selectionParam = (selection: FlowSelection | null): string | null => {
    if (selection === null) {
        return null;
    }
    if (selection.kind === "bar") {
        return `bar:${selection.bar}`;
    }
    if (selection.kind === "day") {
        return `${DAY_PREFIX}${selection.day}`;
    }
    if (selection.kind === "merchant") {
        return `${MERCHANT_PREFIX}${selection.name}`;
    }
    return `${CATEGORY_PREFIX}${selection.categoryId}`;
};

/** The page's own params, plus the category that lives with the other dashboard filters. */
export type FlowPatch = { [Key in keyof CashFlowSearch]?: string | null } & { category?: string | null };

export const patched = (prev: CashFlowSearch, patch: FlowPatch): CashFlowSearch => {
    const next: Record<string, string | undefined> = Object.fromEntries(Object.entries(prev));
    for (const [key, value] of Object.entries(patch)) {
        if (key === "selected" || key === "category" || key === "view") {
            next[key] = value ?? undefined;
        }
    }
    return next;
};
