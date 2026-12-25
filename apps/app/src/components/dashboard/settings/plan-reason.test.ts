import { describe, expect, it } from "vite-plus/test";

import { capOf, countOf, usageRowOf } from "./plan-reason";
import type { PlanCounts } from "./plan-usage";

const COUNTS: PlanCounts = {
    accounts: 4,
    budgets: 2,
    captures: 12,
    currencies: 2,
    installmentApps: 1,
    payoffPlans: 2,
};

describe("usageRowOf", () => {
    it("marks no row when the reason is a page status line instead", () => {
        expect(usageRowOf("profiles")).toBeNull();
        expect(usageRowOf("import")).toBeNull();
        expect(usageRowOf("unknown")).toBeNull();
        expect(usageRowOf(undefined)).toBeNull();
    });
});

describe("countOf", () => {
    it("has no count for a profile, which is Pro only", () => {
        expect(capOf("profiles")).toBeNull();
        expect(countOf("profiles", COUNTS)).toBeNull();
    });
});
