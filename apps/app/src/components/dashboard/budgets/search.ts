import * as Schema from "effect/Schema";

import { Param, searchPatcher } from "@/components/dashboard/search-params";

const Search = Schema.Struct({
    budget: Schema.optional(Param),
    tab: Schema.optional(Param),
});

export const budgetsSearch = Schema.toStandardSchemaV1(Search);

export type BudgetsSearch = typeof Search.Type;

export type BudgetsPatch = { [Key in keyof BudgetsSearch]?: string | null };

export type SetBudgetsSearch = (patch: BudgetsPatch, options?: { replace?: boolean }) => void;

export const BUDGET_TABS = ["budgets", "over", "open"] as const;

export type BudgetTab = (typeof BUDGET_TABS)[number];

export const tabOf = (search: BudgetsSearch): BudgetTab =>
    search.tab === "over" || search.tab === "open" ? search.tab : "budgets";

export const OVERALL = "overall";

export const OPEN_PREFIX = "open:";

export const patched = searchPatcher<BudgetsSearch, BudgetsPatch>();
