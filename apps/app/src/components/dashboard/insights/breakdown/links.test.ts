import { describe, expect, it } from "vite-plus/test";

import { categoryRow } from "../../../../lib/test-ledger";
import { breakdownTransactionsOf } from "./panel";

const categories = [
    categoryRow({ localId: "food", parentId: null }),
    categoryRow({ localId: "groceries", parentId: "food" }),
    categoryRow({ localId: "rent", parentId: null }),
];
const scope = { accounts: [], from: "2026-12-01", to: "2026-12-31" };
const query = { category: null, dimension: "subcategory", metric: "spent" } as const;

describe("breakdown Transactions links in the subcategory view", () => {
    it("links a top-level category with no children, whose top-level filter is exact", () => {
        expect(breakdownTransactionsOf(scope, query, "rent", [], categories)).not.toBeNull();
    });

    it("omits the link where the top-level filter would widen to siblings or children", () => {
        expect(breakdownTransactionsOf(scope, query, "groceries", [], categories)).toBeNull();
        expect(breakdownTransactionsOf(scope, query, "food", [], categories)).toBeNull();
    });
});
