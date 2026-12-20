import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { describe, expect, it } from "vite-plus/test";

import { heldBalance } from "@/components/dashboard/accounts/model";
import { prepareLedger } from "@/lib/dashboard-series-ledger";
import type { LedgerBooks } from "@/lib/ledger-books";

import { accountRow, transactionRow, transferRow } from "../../../lib/test-ledger";
import { balanceAfterRemoval, removedValue, undoPlan } from "./undo-value";

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-12-04T15:00:00Z");

let sequence = 0;
const envelope = (localId: string) => {
    sequence += 1;
    return { deletedAt: null, deviceId: "device", localId, seq: sequence, updatedAt: 0, userId: "owner" };
};

const account = accountRow({
    ...envelope("visa"),
    initialBalanceUsd: 0,
    name: "Visa Banesco",
});

interface EntryFields {
    amountUsd?: number | null;
    currency?: string;
    deletedAt?: number | null;
    feeForId?: string | null;
    income?: boolean;
}

const entry = (localId: string, iso: string, amount: number, fields: EntryFields = {}) =>
    transactionRow({
        ...envelope(localId),
        accountId: "visa",
        amount,
        amountUsd: amount,
        date: at(iso),
        day: at(iso),
        recurringType: RECURRING_TYPE.none,
        ...fields,
    });

const books: LedgerBooks = {
    accounts: [account],
    appMeta: [{ key: "timeZone", value: "UTC" }],
    budgetPlans: [],
    budgets: [],
    categories: [],
    exchangeRates: [],
    installmentAllocations: [],
    installmentPlans: [],
    installments: [],
    mainBudget: [],
    outsideMoves: [],
    outsidePayments: [],
    savingsGoals: [],
    transactionSplits: [],
    transactions: [
        entry("normal", "2026-12-02T16:00:00Z", 20),
        entry("foreign", "2026-12-03T16:00:00Z", 100, { currency: "VES", amountUsd: 1 }),
        entry("future", "2026-12-11T16:00:00Z", 15.49),
    ],
    transfers: [],
};

describe("removedValue", () => {
    it("leaves out future-dated rows and values a foreign row in the account currency", () => {
        const ledger = prepareLedger(books, NOW);
        const ids = new Set(["normal", "foreign", "future"]);

        const removed = removedValue(ledger, "visa", ids);

        expect(removed).toBe(-21);
        expect(balanceAfterRemoval(heldBalance(ledger, "visa"), removed)).toBe(0);
    });

    it("counts a fee linked to an imported entry, which the undo's deletion plan removes too", () => {
        const transactions = [
            entry("imported", "2026-12-02T16:00:00Z", 20),
            entry("fee", "2026-12-02T16:00:00Z", 1.5, { feeForId: "imported" }),
        ];
        const ledger = prepareLedger({ ...books, transactions }, NOW);

        const removed = removedValue(ledger, "visa", ["imported"]);

        expect(balanceAfterRemoval(heldBalance(ledger, "visa"), removed)).toBe(0);
    });
});

it("counts live transfers and omits an ambiguous undo destination even when all entries share one account", () => {
    const record = { createdAccountIds: [], createdCategoryIds: [], entryIds: ["normal", "missing"] };
    const transfer = transferRow({ ...envelope("move"), fromAccountId: "visa", toAccountId: "cash" });
    const ledger = prepareLedger({ ...books, transfers: [transfer] }, NOW);
    const kept = {
        accountIds: [],
        accountKeys: {},
        budgetIds: [],
        categoryIds: [],
        entryIds: record.entryIds,
        expectedBalances: {},
        renamedCategories: [],
        transferIds: ["move", "missing-transfer"],
    };
    const plan = undoPlan(ledger, record, kept, NOW);
    expect(plan.count).toBe(2);
    expect(plan.account).toBeUndefined();
    const single = undoPlan(ledger, record, null, NOW);
    expect(single.count).toBe(1);
    expect(single.account?.localId).toBe("visa");
});
