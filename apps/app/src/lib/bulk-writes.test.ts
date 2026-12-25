import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { describe, expect, it } from "vite-plus/test";

import { bulkEdited, entryEdit, toAccount, toAmount, toCategory, toDay } from "./bulk-writes";
import type { BulkChange } from "./bulk-writes";
import { prepareLedger } from "./dashboard-series-ledger";
import type { RateRow } from "./ledger-books";
import type { RecordBooks } from "./ledger-db";
import {
    accountRow,
    categoryRow,
    installmentPlanRow,
    ledgerBooks,
    rateRow,
    transactionRow,
    transactionSplitRow,
} from "./test-ledger";

const NOW = Date.parse("2026-11-08T15:00:00Z");
const OCT = Date.parse("2026-10-01T15:00:00Z");

const envelope = (localId: string) => ({ deletedAt: null, deviceId: "d", localId, seq: 1, updatedAt: 5, userId: "u" });
const account = (localId: string, currency: string) =>
    accountRow({
        ...envelope(localId),
        currency,
        initialBalanceUsd: 0,
        name: localId,
    });
const entry = (localId: string, extra: Partial<Doc<"transactions">> = {}) =>
    transactionRow({
        ...envelope(localId),
        accountId: "chase",
        amount: 100,
        amountUsd: 100,
        categoryId: "food",
        date: OCT,
        day: OCT,
        month: OCT,
        note: localId,
        ...extra,
    });
const category = (localId: string, income: boolean) =>
    categoryRow({
        ...envelope(localId),
        income,
        name: localId,
    });

const unsplit: RecordBooks = { attachments: [], splits: [] };
const splitOf = (entryId: string, amounts: number[]): RecordBooks => ({
    attachments: [],
    splits: amounts.map((amount, sortOrder) =>
        transactionSplitRow({
            ...envelope(`${entryId}-${sortOrder}`),
            amount,
            categoryId: "food",
            sortOrder,
            transactionId: entryId,
        })
    ),
});

const ledgerWith = (
    transactions: readonly Doc<"transactions">[],
    installmentPlans: readonly Doc<"installmentPlans">[] = [],
    exchangeRates: readonly RateRow[] = []
) =>
    prepareLedger(
        ledgerBooks({
            accounts: [account("chase", "USD"), account("amex", "USD"), account("revolut", "EUR")],
            appMeta: [
                { key: "timeZone", value: "America/Caracas" },
                { key: "currency", value: "USD" },
            ],
            categories: [category("food", false), category("rent", false), category("pay", true)],
            exchangeRates,
            installmentPlans,
            transactions,
        }),
        NOW
    );

const run = (
    transactions: readonly Doc<"transactions">[],
    ids: string[],
    change: BulkChange,
    plans: readonly Doc<"installmentPlans">[] = []
) => bulkEdited(ledgerWith(transactions, plans), unsplit, ids, change, () => "fee note", NOW);

const fieldsOf = (rows: ReturnType<typeof run>["rows"], id: string) =>
    new Map(Object.entries(rows.find((row) => row.localId === id)?.fields ?? {}));

describe("bulkEdited", () => {
    it("keeps selection order and follows each repeated purchase with its first live fee", () => {
        const fee = { amount: 3, amountUsd: 3, feeForId: "a" };
        const { rows, skipped } = run(
            [
                entry("a"),
                entry("b"),
                entry("deleted", { ...fee, deletedAt: NOW }),
                entry("first", fee),
                entry("second", fee),
            ],
            ["b", "a", "missing", "a"],
            toCategory("rent", false)
        );
        expect(rows.map((row) => row.localId)).toStrictEqual(["b", "a", "first", "a", "first"]);
        expect(skipped).toBe(1);
    });

    it("moves an entry and its card fee to a new account without touching what they cost", () => {
        const fee = entry("fee", { amount: 3, amountUsd: 3, categoryId: null, feeForId: "a", feeRate: null });
        const { count, rows } = run([entry("a"), fee], ["a"], toAccount("amex"));
        expect(count).toBe(1);
        expect(fieldsOf(rows, "a").get("accountId")).toBe("amex");
        expect(fieldsOf(rows, "a").get("amount")).toBe(100);
        expect(fieldsOf(rows, "a").get("amountUsd")).toBe(100);
        expect(fieldsOf(rows, "fee").get("accountId")).toBe("amex");
        expect(fieldsOf(rows, "fee").get("amount")).toBe(3);
    });

    it("keeps an entry's own currency on an account in another one", () => {
        const { rows } = run([entry("a")], ["a"], toAccount("revolut"));
        expect(fieldsOf(rows, "a").get("currency")).toBe("USD");
        expect(fieldsOf(rows, "a").get("amount")).toBe(100);
    });

    it("gives a category only to entries of its kind", () => {
        const { count, rows, skipped } = run(
            [entry("spent"), entry("paid", { categoryId: "pay", income: true })],
            ["spent", "paid"],
            toCategory("rent", false)
        );
        expect([count, skipped]).toStrictEqual([1, 1]);
        expect(fieldsOf(rows, "spent").get("categoryId")).toBe("rent");
        expect(rows.some((row) => row.localId === "paid")).toBe(false);
    });

    it("skips what the drawer would not edit: transfers, their fees, card fees and financed entries", () => {
        const { count, rows, skipped } = run(
            [
                entry("plain"),
                entry("charge", { installmentId: "i" }),
                entry("bought"),
                entry("card", { feeForId: "plain" }),
                entry("wire", { transferId: "t" }),
            ],
            ["a-transfer", "charge", "bought", "card", "wire", "plain"],
            toAccount("amex"),
            [
                installmentPlanRow({
                    ...envelope("p"),
                    accountId: "chase",
                    transactionId: "bought",
                }),
            ]
        );
        expect([count, skipped]).toStrictEqual([1, 5]);
        expect(rows.map((row) => row.localId)).not.toContain("wire");
        expect(rows.map((row) => row.localId)).not.toContain("charge");
    });

    it("moves to the ledger's day and keeps each entry's time, across the UTC midnight", () => {
        // 22:30 on Sep 30 in Caracas, already Oct 1 in UTC.
        const late = entry("late", { date: Date.parse("2026-10-01T02:30:45.500Z") });
        const { rows } = run([late], ["late"], toDay("2026-10-20"));
        const fields = fieldsOf(rows, "late");
        expect(fields.get("date")).toBe(Date.parse("2026-10-21T02:30:45.500Z"));
        expect(fields.get("day")).toBe(Date.parse("2026-10-20T04:00:00Z"));
        expect(fields.get("month")).toBe(Date.parse("2026-10-01T04:00:00Z"));
    });
});

describe("entryEdit", () => {
    const edit = (transactions: readonly Doc<"transactions">[], id: string, text: string) =>
        entryEdit(ledgerWith(transactions), unsplit, id, toAmount(text), () => "fee note", NOW);

    it("rewrites the amount in the entry's own currency and recharges a percentage fee", () => {
        const fee = entry("fee", { amount: 3, amountUsd: 3, categoryId: null, feeForId: "a", feeRate: 0.03 });
        const result = edit([entry("a"), fee], "a", "1,240.00");
        const rows = "rows" in result ? result.rows : [];
        expect(fieldsOf(rows, "a").get("amount")).toBe(1240);
        expect(fieldsOf(rows, "a").get("currency")).toBe("USD");
        expect(fieldsOf(rows, "fee").get("amount")).toBe(37.2);
    });

    it("refuses an empty or zero amount with the drawer's reason", () => {
        expect(edit([entry("a")], "a", "0")).toStrictEqual({ refusal: "amount" });
        expect(edit([entry("a")], "a", "")).toStrictEqual({ refusal: "amount" });
    });

    it("locks a card fee and a transfer leg", () => {
        expect(edit([entry("a"), entry("card", { feeForId: "a" })], "card", "5")).toStrictEqual({ refusal: "locked" });
        expect(edit([entry("wire", { transferId: "t" })], "wire", "5")).toStrictEqual({ refusal: "locked" });
    });

    it("edits a plan's purchase alone, as the phone does, and still locks the plan's charges", () => {
        const ledger = ledgerWith(
            [entry("bought"), entry("charge", { installmentId: "i" })],
            [
                installmentPlanRow({
                    ...envelope("p"),
                    accountId: "chase",
                    transactionId: "bought",
                }),
            ]
        );
        const bought = entryEdit(ledger, unsplit, "bought", toAmount("1,200.00"), () => "fee note", NOW);
        const rows = "rows" in bought ? bought.rows : [];
        expect(rows.map((row) => `${row.table}:${row.localId}`)).toStrictEqual(["transactions:bought"]);
        expect(fieldsOf(rows, "bought").get("amount")).toBe(1200);
        expect(entryEdit(ledger, unsplit, "charge", toAmount("5"), () => "fee note", NOW)).toStrictEqual({
            refusal: "locked",
        });
    });

    it("refuses an amount its split no longer adds up to, and still recategorizes an entry whose split is off", () => {
        const ledger = ledgerWith(
            [entry("a")],
            [installmentPlanRow({ ...envelope("p"), accountId: "chase", transactionId: "a" })]
        );
        const note = () => "fee note";
        expect(entryEdit(ledger, splitOf("a", [60, 40]), "a", toAmount("120"), note, NOW)).toStrictEqual({
            refusal: "split",
        });
        expect("rows" in entryEdit(ledger, splitOf("a", [100]), "a", toAmount("120"), note, NOW)).toBe(true);
        expect("rows" in entryEdit(ledger, splitOf("a", [60, 30]), "a", toCategory("rent", false), note, NOW)).toBe(
            true
        );
        // $10.40 split as 5.60 + 4.80 stays balanced only in USD's decimals, so JPY must be refused outright.
        expect(
            entryEdit(
                ledgerWith(
                    [entry("a", { amount: 10.4, amountUsd: 10.4 })],
                    [],
                    [rateRow({ date: "2026-09-30", quote: "JPY", rate: 150, rateType: "official" })]
                ),
                splitOf("a", [5.6, 4.8]),
                "a",
                () => ({ currency: "JPY" }),
                note,
                NOW
            )
        ).toStrictEqual({ refusal: "split" });
    });
});
