import { describe, expect, it } from "vite-plus/test";

import { analyzeSnapshot, balanceGaps } from "../analysis";
import { defaultChoices } from "../defaults";
import { buildImportPlan } from "../plan";
import { readChurupitosExport } from "./churupitos";
import { EMPTY_LEDGER } from "./ledger-fixture";

const EXAMPLE = `{
    "format": "churupitos-export",
    "version": 1,
    "exportedAt": "2026-12-28T14:03:00.000Z",
    "accounts": [
        { "id": "a1", "name": "Mercantil", "kind": "bank", "currency": "VES", "balance": "8790.00", "color": "#1D4ED8", "archived": false },
        { "id": "a2", "name": "Binance", "kind": "wallet", "currency": "USDT", "balance": "119.50", "archived": false }
    ],
    "categories": [
        { "id": "c1", "name": "Comida", "type": "expense", "parentId": null, "color": "#F97316", "archived": false, "monthlyBudgetUsd": "200.00" },
        { "id": "c2", "name": "Restaurantes", "type": "expense", "parentId": "c1", "archived": false }
    ],
    "movements": [
        { "type": "openingBalance", "id": "m1", "date": "2026-12-01", "createdAt": "2026-12-01T13:00:00.000Z", "accountId": "a1", "amount": "10000.00" },
        { "type": "openingBalance", "id": "m2", "date": "2026-12-01", "createdAt": "2026-12-01T13:01:00.000Z", "accountId": "a2", "amount": "100.00" },
        { "type": "expense", "id": "m3", "date": "2026-12-02", "createdAt": "2026-12-02T17:30:00.000Z", "accountId": "a1", "categoryId": "c2", "amount": "1200.00", "currency": "VES", "unitsPerUsd": "300.00", "description": "Almuerzo", "notes": null },
        { "type": "transfer", "id": "m4", "date": "2026-12-03", "createdAt": "2026-12-03T15:00:00.000Z", "fromAccountId": "a2", "toAccountId": "a1", "fromAmount": "0.50", "toAmount": "150.00", "fee": { "accountId": "a1", "amount": "10.00" }, "description": "Cambio", "notes": null },
        { "type": "adjustment", "id": "m5", "date": "2026-12-04", "createdAt": "2026-12-04T12:00:00.000Z", "accountId": "a1", "amount": "-150.00" },
        { "type": "income", "id": "m6", "date": "2026-12-05", "createdAt": "2026-12-05T12:00:00.000Z", "accountId": "a2", "categoryId": null, "amount": "20.00", "currency": "USDT", "description": "Pago", "notes": null }
    ]
}`;

function readExport(input: {
    accounts: readonly object[];
    categories?: readonly object[];
    movements: readonly object[];
}) {
    const result = readChurupitosExport(
        JSON.stringify({
            accounts: input.accounts,
            categories: input.categories ?? [],
            format: "churupitos-export",
            movements: input.movements,
            version: 1,
        })
    );
    expect(result.ok).toBeTruthy();
    if (!result.ok) {
        throw new Error(`export did not read: ${result.error.kind}`);
    }
    return result.snapshot;
}

describe("readChurupitosExport", () => {
    it("reads every movement type with matching balances and freezes the recorded VES rate", () => {
        const reading = readChurupitosExport(EXAMPLE);
        expect(reading.ok).toBeTruthy();
        if (!reading.ok) {
            throw new Error(`export did not read: ${reading.error.kind}`);
        }
        const { snapshot } = reading;
        expect(snapshot.unreadRowCount).toBe(0);
        expect(balanceGaps(snapshot)).toStrictEqual([]);

        const analysis = analyzeSnapshot(snapshot, EMPTY_LEDGER);
        const plan = buildImportPlan(
            snapshot,
            analysis,
            defaultChoices(snapshot, analysis, EMPTY_LEDGER),
            EMPTY_LEDGER
        );
        const lunch = plan.entries.find((entry) => entry.currency === "VES" && entry.amount === 1200);
        expect(lunch?.exchangeRate).toBe(300);
    });

    it("keeps a transfer fee separate so both accounts still match their balance", () => {
        const snapshot = readExport({
            accounts: [
                { id: "a", name: "Wallet", kind: "wallet", currency: "USD", balance: "74.50", archived: false },
                { id: "b", name: "Bank", kind: "bank", currency: "USD", balance: "25.00", archived: false },
            ],
            movements: [
                {
                    type: "openingBalance",
                    id: "m1",
                    date: "2026-12-01",
                    createdAt: "2026-12-01T12:00:00.000Z",
                    amount: "100.00",
                    accountId: "a",
                },
                {
                    type: "transfer",
                    id: "m2",
                    date: "2026-12-03",
                    createdAt: "2026-12-03T15:00:00.000Z",
                    fromAccountId: "a",
                    toAccountId: "b",
                    fromAmount: "25.00",
                    toAmount: "25.00",
                    fee: { accountId: "a", amount: "0.50" },
                    description: "Cambio",
                    notes: null,
                },
            ],
        });

        expect(snapshot.transfers).toStrictEqual([
            expect.objectContaining({
                fromAccountUid: "churupitos:account:a",
                fromAmount: 25,
                toAccountUid: "churupitos:account:b",
                toAmount: 25,
            }),
        ]);
        expect(snapshot.entries).toStrictEqual([
            expect.objectContaining({
                accountUid: "churupitos:account:a",
                amount: 0.5,
                categoryUid: null,
                currency: "USD",
                income: false,
                note: "Comisión: Cambio",
                uid: "churupitos:fee:m2",
            }),
        ]);
        expect(balanceGaps(snapshot)).toStrictEqual([]);
    });

    it("leaves defaultAmount null for a EUR entry without unitsPerUsd", () => {
        const snapshot = readExport({
            accounts: [{ id: "a", name: "Euro", kind: "bank", currency: "EUR", balance: "10.00", archived: false }],
            movements: [
                {
                    type: "openingBalance",
                    id: "m1",
                    date: "2026-12-01",
                    createdAt: "2026-12-01T12:00:00.000Z",
                    accountId: "a",
                    amount: "20.00",
                },
                {
                    type: "expense",
                    id: "m2",
                    date: "2026-12-02",
                    createdAt: "2026-12-02T12:00:00.000Z",
                    accountId: "a",
                    categoryId: null,
                    amount: "10.00",
                    currency: "EUR",
                    description: "Cena",
                    notes: null,
                },
            ],
        });

        expect(snapshot.entries).toStrictEqual([
            expect.objectContaining({
                accountAmount: 10,
                amount: 10,
                currency: "EUR",
                defaultAmount: null,
                uid: "churupitos:tx:m2",
            }),
        ]);
        expect(balanceGaps(snapshot)).toStrictEqual([]);
    });

    it("charges a USD account for a VES entry once", () => {
        const snapshot = readExport({
            accounts: [{ id: "a", name: "Wallet", kind: "wallet", currency: "USD", balance: "9.00", archived: false }],
            movements: [
                {
                    type: "openingBalance",
                    id: "m1",
                    date: "2026-12-01",
                    createdAt: "2026-12-01T12:00:00.000Z",
                    accountId: "a",
                    amount: "10.00",
                },
                {
                    type: "expense",
                    id: "m2",
                    date: "2026-12-02",
                    createdAt: "2026-12-02T12:00:00.000Z",
                    accountId: "a",
                    categoryId: null,
                    amount: "300.00",
                    currency: "VES",
                    unitsPerUsd: "300.00",
                    description: "Taxi",
                    notes: null,
                },
            ],
        });

        const analysis = analyzeSnapshot(snapshot, EMPTY_LEDGER);
        const plan = buildImportPlan(
            snapshot,
            analysis,
            defaultChoices(snapshot, analysis, EMPTY_LEDGER),
            EMPTY_LEDGER
        );
        expect(plan.accounts.map((account) => account.initialBalance)).toStrictEqual([10]);
    });

    it("keeps the VES side of a transfer from a BTC account", () => {
        const snapshot = readExport({
            accounts: [
                { id: "btc", name: "Bitcoin", kind: "wallet", currency: "BTC", balance: "0.50", archived: false },
                { id: "ves", name: "Bolívares", kind: "bank", currency: "VES", balance: "150.00", archived: false },
            ],
            movements: [
                {
                    type: "transfer",
                    id: "m1",
                    date: "2026-12-03",
                    createdAt: "2026-12-03T15:00:00.000Z",
                    fromAccountId: "btc",
                    toAccountId: "ves",
                    fromAmount: "0.50",
                    toAmount: "150.00",
                    description: "Cambio",
                    notes: null,
                },
            ],
        });

        expect(snapshot.accounts.map((account) => account.uid)).toStrictEqual(["churupitos:account:ves"]);
        expect(snapshot.transfers).toStrictEqual([
            expect.objectContaining({
                fromAccountUid: null,
                fromAmount: 150,
                fromCurrency: "VES",
                toAccountUid: "churupitos:account:ves",
                toAmount: 150,
                toCurrency: "VES",
            }),
        ]);
        expect(balanceGaps(snapshot)).toStrictEqual([]);
        expect(snapshot.unreadRowCount).toBe(0);
    });

    it("counts a malformed movement and an unknown type as unread and keeps the rest", () => {
        const snapshot = readExport({
            accounts: [{ id: "a", name: "Wallet", kind: "wallet", currency: "USD", balance: "10.00", archived: false }],
            movements: [
                {
                    type: "openingBalance",
                    id: "m1",
                    date: "2026-12-01",
                    createdAt: "2026-12-01T12:00:00.000Z",
                    accountId: "a",
                    amount: "20.00",
                },
                {
                    type: "expense",
                    id: "m2",
                    date: "2026-12-02",
                    createdAt: "2026-12-02T12:00:00.000Z",
                    accountId: "a",
                    categoryId: null,
                    amount: "10.00",
                    currency: "USD",
                    description: "Café",
                    notes: null,
                },
                {
                    type: "expense",
                    id: "m3",
                    date: "2026-12-03",
                    createdAt: "2026-12-03T12:00:00.000Z",
                    accountId: "a",
                    categoryId: null,
                    amount: "12,50",
                    currency: "USD",
                    description: "Malformed",
                    notes: null,
                },
                {
                    type: "refund",
                    id: "m4",
                    date: "2026-12-04",
                    createdAt: "2026-12-04T12:00:00.000Z",
                    accountId: "a",
                    amount: "5.00",
                },
            ],
        });

        expect(snapshot.unreadRowCount).toBe(2);
        expect(snapshot.entries.map((entry) => entry.uid)).toStrictEqual(["churupitos:tx:m2"]);
        expect(balanceGaps(snapshot)).toStrictEqual([]);
    });
});
