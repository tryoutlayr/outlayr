import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { describe, expect, it } from "vite-plus/test";

import { undoRows } from "./import-writes";
import type { LedgerBooks } from "./ledger-books";
import { accountRow, budgetRow, categoryRow, ledgerBooks, transactionRow, transferRow } from "./test-ledger";

const NOW = Date.parse("2026-11-08T15:00:00Z");
const DAY = Date.parse("2026-10-15T15:00:00Z");

const envelope = (localId: string) => ({
    deletedAt: null,
    deviceId: "phone",
    localId,
    seq: 7,
    updatedAt: 5,
    userId: "owner",
});

const liveKeys = (localId: string) => ({ $key: localId, $origin: "remote" });

const entry = (localId: string, accountId: string, categoryId: string) =>
    Object.assign(
        transactionRow({
            ...envelope(localId),
            accountId,
            amount: 10,
            amountUsd: 10,
            categoryId,
            date: DAY,
            day: DAY,
            exchangeRate: 1,
            month: DAY,
            note: localId,
        }),
        liveKeys(localId)
    );

const category = (localId: string) =>
    Object.assign(
        categoryRow({
            ...envelope(localId),
            color: "#B56858",
            dateCreated: 1,
            name: localId,
        }),
        liveKeys(localId)
    );

const account = (localId: string) =>
    Object.assign(
        accountRow({
            ...envelope(localId),
            dateCreated: 1,
            initialBalanceDate: DAY,
            initialBalanceUsd: 0,
            kind: "asset",
            name: localId,
        }),
        liveKeys(localId)
    );

const budget = (localId: string, categoryId: string) =>
    Object.assign(
        budgetRow({
            ...envelope(localId),
            amount: 10,
            amountUsd: 10,
            categoryId,
            dateCreated: 1,
            startDate: DAY,
            type: BUDGET_TYPE.month,
        }),
        liveKeys(localId)
    );

const transfer = (localId: string, fromAccountId: string, toAccountId: string): Doc<"transfers"> =>
    Object.assign(
        transferRow({
            ...envelope(localId),
            date: DAY,
            dateCreated: 1,
            day: DAY,
            fromAccountId,
            fromAmount: 10,
            fromAmountUsd: 10,
            month: DAY,
            toAccountId,
            toAmount: 10,
            toAmountUsd: 10,
        }),
        liveKeys(localId)
    );

const books = (patch: Partial<LedgerBooks>) =>
    ledgerBooks({
        appMeta: [{ key: "currency", value: "USD" }],
        ...patch,
    });

describe("undoRows", () => {
    it("keeps what the import made when an entry logged since still uses it", () => {
        const ledger = books({
            accounts: [account("wallet"), account("card")],
            categories: [category("coffee"), category("tea")],
            transactions: [
                entry("imported-1", "wallet", "coffee"),
                entry("imported-2", "card", "tea"),
                entry("logged-later", "wallet", "coffee"),
            ],
        });

        const { count, rows } = undoRows(
            ledger,
            {
                accountIds: ["wallet", "card"],
                categoryIds: ["coffee", "tea"],
                entryIds: ["imported-1", "imported-2"],
            },
            NOW
        );

        expect(count).toBe(2);
        expect(rows.map((row) => `${row.table}/${row.localId}`).toSorted()).toStrictEqual([
            "accounts/card",
            "categories/tea",
            "transactions/imported-1",
            "transactions/imported-2",
        ]);
    });

    it("keeps an account a later transfer moves money through and a category a later budget tracks", () => {
        const ledger = books({
            accounts: [account("card")],
            budgets: [budget("tea-budget", "tea")],
            categories: [category("tea")],
            transactions: [entry("imported", "card", "tea")],
            transfers: [transfer("later-move", "card", "cash")],
        });

        const { rows } = undoRows(ledger, { accountIds: ["card"], categoryIds: ["tea"], entryIds: ["imported"] }, NOW);

        expect(rows.map((row) => `${row.table}/${row.localId}`)).toStrictEqual(["transactions/imported"]);
    });

    it("keeps the imported parent of an imported category something logged later still uses", () => {
        const ledger = books({
            categories: [category("food"), { ...category("bakery"), parentId: "food" }],
            transactions: [entry("imported", "cash", "bakery"), entry("logged-later", "cash", "bakery")],
        });

        const { rows } = undoRows(
            ledger,
            { accountIds: [], categoryIds: ["food", "bakery"], entryIds: ["imported"] },
            NOW
        );

        expect(rows.map((row) => `${row.table}/${row.localId}`)).toStrictEqual(["transactions/imported"]);
    });
});
