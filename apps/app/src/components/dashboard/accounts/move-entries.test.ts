import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import type { LedgerOpening } from "@outlayr/money/ledger-view";
import { describe, expect, it } from "vite-plus/test";

import { prepareLedger } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { RecordBooks } from "@/lib/ledger-db";
import {
    accountRow,
    categoryRow,
    installmentPlanRow,
    ledgerBooks,
    transactionRow,
    transferRow,
} from "@/lib/test-ledger";

import { movePlan } from "./move-entries";

const NOW = Date.parse("2026-11-08T15:00:00Z");
const OCT = Date.parse("2026-10-01T15:00:00Z");
const DEC = Date.parse("2026-12-01T15:00:00Z");

const envelope = (localId: string) => ({ deletedAt: null, deviceId: "d", localId, seq: 1, updatedAt: 5, userId: "u" });
const account = (localId: string, currency: string, extra: Partial<Doc<"accounts">> = {}) =>
    accountRow({
        ...envelope(localId),
        currency,
        initialBalanceUsd: 0,
        name: localId,
        ...extra,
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

const ledgerWith = (
    transactions: readonly Doc<"transactions">[],
    installmentPlans: readonly Doc<"installmentPlans">[] = [],
    transfers: readonly Doc<"transfers">[] = []
) =>
    prepareLedger(
        ledgerBooks({
            accounts: [
                account("chase", "USD"),
                account("amex", "USD"),
                account("revolut", "EUR"),
                account("old", "USD", { archivedAt: OCT }),
                account("ana", "USD", { kind: "person" }),
            ],
            appMeta: [
                { key: "timeZone", value: "America/Caracas" },
                { key: "currency", value: "USD" },
            ],
            budgetPlans: [],
            budgets: [],
            categories: [
                categoryRow({
                    ...envelope("food"),
                    name: "food",
                }),
            ],
            installmentPlans,
            transactions,
            transfers,
        }),
        NOW
    );

const unsplit: RecordBooks = { attachments: [], splits: [] };
const plan = (ledger: Ledger, toId = "amex") => movePlan(ledger, unsplit, "chase", toId, () => "fee note", NOW);
const ready = (ledger: Ledger, toId = "amex") => {
    const result = plan(ledger, toId);
    if (result.kind !== "ready") {
        throw new Error(`expected a plan, got ${result.kind}`);
    }
    return result;
};
const fieldsOf = (result: ReturnType<typeof ready>, id: string) =>
    new Map(Object.entries(result.rows.find((row) => row.localId === id)?.fields ?? {}));

describe("movePlan", () => {
    it("moves each entry with its card fee at the same cost, and leaves transfers and plan entries behind", () => {
        const result = ready(
            ledgerWith(
                [
                    entry("plain"),
                    entry("fee", { amount: 3, amountUsd: 3, categoryId: null, feeForId: "plain", feeRate: null }),
                    entry("charge", { installmentId: "i" }),
                    entry("bought"),
                    entry("wire", { transferId: "t" }),
                ],
                [
                    installmentPlanRow({
                        ...envelope("p"),
                        accountId: "chase",
                        transactionId: "bought",
                    }),
                ]
            )
        );
        expect([result.count, result.locked, result.review]).toStrictEqual([1, 3, 0]);
        expect(fieldsOf(result, "plain").get("accountId")).toBe("amex");
        expect(fieldsOf(result, "plain").get("amount")).toBe(100);
        expect(fieldsOf(result, "fee").get("accountId")).toBe("amex");
        expect(fieldsOf(result, "fee").get("amount")).toBe(3);
        expect(result.rows.map((row) => row.localId).toSorted()).toStrictEqual(["fee", "plain"]);
    });

    it("holds back an entry whose fee would change currency, instead of re-denominating it", () => {
        const result = ready(
            ledgerWith([
                entry("plain"),
                entry("fee", { amount: 3, amountUsd: 3, categoryId: null, feeForId: "plain", feeRate: null }),
                entry("bare"),
            ]),
            "revolut"
        );
        expect([result.count, result.review]).toStrictEqual([1, 1]);
        expect(result.rows.map((row) => row.localId)).toStrictEqual(["bare"]);
    });

    it("keeps a moved entry's own currency and amount, and counts it as foreign to the destination", () => {
        const result = ready(ledgerWith([entry("plain")]), "revolut");
        expect(fieldsOf(result, "plain").get("currency")).toBe("USD");
        expect(fieldsOf(result, "plain").get("amount")).toBe(100);
        expect(result.foreign).toBe(1);
    });

    it("holds back what a move would also change: a split's loan, a schedule, a USD value re-frozen", () => {
        const loan = transferRow({
            ...envelope("loan"),
            date: OCT,
            dateCreated: OCT,
            day: OCT,
            fromAccountId: "chase",
            fromAmount: 100,
            fromAmountUsd: 100,
            month: OCT,
            splitForId: "split",
            toAccountId: "ana",
            toAmount: 100,
            toAmountUsd: 100,
        });
        const result = ready(
            ledgerWith(
                [
                    entry("plain"),
                    entry("split"),
                    entry("monthly", { recurringType: 3 }),
                    entry("bare", { currency: null }),
                ],
                [],
                [loan]
            )
        );
        expect([result.count, result.review]).toStrictEqual([1, 3]);
        expect(result.rows.map((row) => row.localId)).toStrictEqual(["plain"]);
    });

    it("counts scheduled entries as staying", () => {
        const result = ready(ledgerWith([entry("posted"), entry("ahead", { date: DEC, day: DEC, month: DEC })]));
        expect([result.count, result.locked]).toStrictEqual([1, 1]);
    });

    it("refuses while only part of the history is loaded, and when the destination closed or is a person", () => {
        const ledger = ledgerWith([entry("plain")]);
        // SAFETY: only its presence matters here.
        expect(plan({ ...ledger, opening: {} as LedgerOpening }).kind).toBe("partial");
        expect(plan(ledger, "old").kind).toBe("gone");
        expect(plan(ledger, "chase").kind).toBe("gone");
        expect(plan(ledger, "ana").kind).toBe("gone");
    });

    it("stamps a different preview once an entry changes or a new one lands", () => {
        const before = ready(ledgerWith([entry("plain")])).stamp;
        expect(ready(ledgerWith([{ ...entry("plain"), updatedAt: 6 }])).stamp).not.toBe(before);
        expect(ready(ledgerWith([entry("plain"), entry("new")])).stamp).not.toBe(before);
        expect(ready(ledgerWith([entry("plain")])).stamp).toBe(before);
    });
});
