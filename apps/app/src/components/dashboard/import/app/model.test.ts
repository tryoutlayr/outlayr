import { analyzeSnapshot } from "@outlayr/importer/analysis";
import { defaultChoices } from "@outlayr/importer/defaults";
import type { ImportSnapshot, OutlayrLedgerState } from "@outlayr/importer/types";
import { describe, expect, it } from "vite-plus/test";

import { balanceCheck } from "./model";

describe("balanceCheck", () => {
    it("attributes a merged source's shortfall to the final account instead of reporting a match", () => {
        const ledger: OutlayrLedgerState = {
            accounts: [],
            budgetCategoryIds: [],
            categories: [],
            currency: "USD",
            currencyChosen: true,
            entries: [],
            offsetAt: () => 0,
            presetLabel: (name) => name,
        };
        const snapshot: ImportSnapshot = {
            accounts: ["cash", "wallet", "checking"].map((uid, position) => ({
                currency: "USD",
                hidden: false,
                mmColor: null,
                mmIcon: null,
                position,
                removed: false,
                storedBalance: uid === "cash" ? 50 : 0,
                title: uid,
                uid,
            })),
            categories: [],
            defaultCurrency: "USD",
            entries: [],
            reminderCount: 0,
            removedEntryCount: 0,
            transfers: [],
            unreadRowCount: 0,
            version: 1,
        };
        const analysis = analyzeSnapshot(snapshot, ledger);
        const result = balanceCheck({
            analysis,
            app: "bluecoins",
            ledger,
            snapshot,
            name: "backup",
            size: 0,
            unresolvedAccounts: [],
            choices: {
                ...defaultChoices(snapshot, analysis, ledger),
                accounts: {
                    cash: { kind: "merge", intoUid: "wallet" },
                    wallet: { kind: "merge", intoUid: "checking" },
                    checking: { kind: "new", accountKind: "asset" },
                },
            },
        });
        expect(result.compared).toHaveLength(1);
        expect(result.matchCount).toBe(0);
        expect(result.gaps).toMatchObject([{ accountUid: "cash", destination: "checking" }]);
    });
});
