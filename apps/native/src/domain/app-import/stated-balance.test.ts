import { analyzeSnapshot } from "@outlayr/importer/analysis";
import { defaultChoices } from "@outlayr/importer/defaults";
import { buildImportPlan } from "@outlayr/importer/plan";
import { describe, expect, it } from "vite-plus/test";

import type { AppImportDraft } from "@/lib/app-import-session";
import { emptyLedger, openMoneyManagerSnapshot } from "@/lib/test-money-manager";

import { typedBalance, withStatedBalance } from "./stated-balance";

/** Rial's export carries no balances, so every account starts from its movements. */
function rialDraft(): AppImportDraft {
    const base = openMoneyManagerSnapshot();
    const snapshot = {
        ...base,
        accounts: base.accounts.map((account) => ({ ...account, storedBalance: null })),
    };
    const analysis = analyzeSnapshot(snapshot, emptyLedger);
    return {
        analysis,
        choices: defaultChoices(snapshot, analysis, emptyLedger),
        fileName: "rial-movimientos.csv",
        ledger: emptyLedger,
        snapshot,
        source: { app: "rial", name: "rial-movimientos.csv", uri: "file:///rial-movimientos.csv" },
        unresolvedAccounts: [],
    };
}

describe("withStatedBalance", () => {
    it("makes a gap and an opening balance that lands the account on the stated balance", () => {
        const base = rialDraft();
        const stated = withStatedBalance(base, "cash", 100);

        expect(stated.snapshot.accounts.find((account) => account.uid === "cash")?.storedBalance).toBe(100);
        expect(stated.choices).toBe(base.choices);

        const plan = buildImportPlan(stated.snapshot, stated.analysis, stated.choices, stated.ledger);
        expect(plan.accounts.find((account) => account.key === "cash")?.initialBalance).toBe(136);
    });

    it("opens the account on its movements again when the balance is removed", () => {
        const stated = withStatedBalance(rialDraft(), "cash", 100);
        const cleared = withStatedBalance(stated, "cash", null);

        expect(cleared.snapshot.accounts.find((account) => account.uid === "cash")?.storedBalance).toBeNull();

        const plan = buildImportPlan(cleared.snapshot, cleared.analysis, cleared.choices, cleared.ledger);
        expect(plan.accounts.find((account) => account.key === "cash")?.initialBalance).toBe(0);
    });
});

describe(typedBalance, () => {
    it("reads a pasted amount's last separator as the decimal one", () => {
        expect(typedBalance("", "1,234.56", 2)).toBe("1234.56");
        expect(typedBalance("", "1.234,56", 2)).toBe("1234.56");
    });

    it("reads a paste that replaces a longer amount as a paste", () => {
        expect(typedBalance("100000000", "1,234.56", 2)).toBe("1234.56");
        expect(typedBalance("1234.56", "1,234.56", 2)).toBe("1234.56");
    });

    it("keeps a typed decimal when a second separator is tapped", () => {
        expect(typedBalance("12.34", "12.34.", 2)).toBe("12.34");
    });
});
