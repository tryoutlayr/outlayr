import type { Doc } from "@outlayr/backend/convex/_generated/dataModel";
import { describe, expect, it } from "vite-plus/test";

import { planViews } from "@/components/dashboard/installments/model";
import { prepareLedger } from "@/lib/dashboard-series-ledger";
import { freePayments } from "@/lib/installment-allocations";
import { allocatedPayment } from "@/lib/installment-writes";
import type { LedgerBooks } from "@/lib/ledger-books";
import {
    accountRow,
    docOf,
    installmentPlanRow,
    installmentRow,
    ledgerBooks,
    transactionRow,
    transferRow,
} from "@/lib/test-ledger";

const NOW = Date.parse("2026-11-10T15:00:00Z");
const DUE = ["2026-10-01", "2026-11-01", "2026-12-01"] as const;

const envelope = (localId: string) => ({ deletedAt: null, deviceId: "d", localId, seq: 1, updatedAt: 0, userId: "u" });

const transfer = (localId: string, day: string, amount: number, change: Partial<Doc<"transfers">> = {}) =>
    transferRow({
        ...envelope(localId),
        date: Date.parse(`${day}T12:00:00Z`),
        day: Date.parse(`${day}T00:00:00Z`),
        fromAccountId: "checking",
        fromAmount: amount,
        fromAmountUsd: amount,
        installmentPlanId: null,
        month: Date.parse(`${day.slice(0, 8)}01T00:00:00Z`),
        toAccountId: "card",
        toAmount: amount,
        toAmountUsd: amount,
        ...change,
    });

function ledgerWith({
    allocations = [],
    transfers = [],
}: {
    allocations?: [number, string][];
    transfers?: ReturnType<typeof transfer>[];
}) {
    return prepareLedger(
        ledgerBooks({
            accounts: [
                accountRow({
                    ...envelope("card"),
                    initialBalanceUsd: 0,
                    kind: "liability",
                    name: "card",
                }),
                accountRow({
                    ...envelope("checking"),
                    initialBalanceUsd: 0,
                    kind: "asset",
                    name: "checking",
                }),
            ],
            appMeta: [{ key: "timeZone", value: "UTC" }],
            installmentAllocations: allocations.map(([amount, transferId], index) =>
                docOf<"installmentAllocations">({
                    ...envelope(`alloc${index}`),
                    amount,
                    dateCreated: Date.parse("2026-10-05T12:00:00Z"),
                    planId: "plan",
                    transferId,
                })
            ),
            installmentPlans: [
                installmentPlanRow({
                    ...envelope("plan"),
                    accountId: "card",
                    transactionId: "desk",
                }),
            ],
            installments: DUE.map((day, index) =>
                installmentRow({
                    ...envelope(`i${index + 1}`),
                    amount: 100,
                    dueDate: Date.parse(`${day}T00:00:00Z`),
                    planId: "plan",
                    sequence: index + 1,
                })
            ),
            transactions: [
                transactionRow({
                    ...envelope("desk"),
                    accountId: "card",
                    amount: 300,
                    amountUsd: 300,
                    date: Date.parse("2026-09-01T12:00:00Z"),
                    day: Date.parse("2026-09-01T00:00:00Z"),
                    month: Date.parse("2026-09-01T00:00:00Z"),
                    note: "Desk",
                }),
            ],
            transfers,
        }),
        NOW
    );
}

describe("freePayments", () => {
    it("offers only live, untagged transfers into the plan's account after the purchase, newest first", () => {
        const ledger = ledgerWith({
            allocations: [
                [50, "part"],
                [50, "spent"],
            ],
            transfers: [
                transfer("early", "2026-08-01", 80),
                transfer("future", "2026-12-01", 80),
                transfer("tagged", "2026-10-01", 80, { installmentPlanId: "plan" }),
                transfer("euro", "2026-10-02", 80, { toCurrency: "EUR" }),
                transfer("elsewhere", "2026-10-03", 80, { toAccountId: "checking" }),
                transfer("spent", "2026-10-06", 50),
                transfer("part", "2026-10-04", 150),
                transfer("z-tie", "2026-10-04", 20),
                transfer("a-tie", "2026-10-04", 20),
                transfer("newest", "2026-10-10", 40),
            ],
        });
        expect(freePayments(ledger.books, "plan", NOW).map(({ free, transferId }) => [transferId, free])).toStrictEqual(
            [
                ["newest", 40],
                ["a-tie", 20],
                ["part", 100],
                ["z-tie", 20],
            ]
        );
    });
});

describe("allocatedPayment", () => {
    it("pays only the covered installment", () => {
        const ledger = ledgerWith({ transfers: [transfer("fund", "2026-10-01", 100)] });
        const row = allocatedPayment({ id: "plan" }, { amount: 100, transferId: "fund" }, "alloc1", NOW);
        const books: LedgerBooks = {
            ...ledger.books,
            installmentAllocations: [
                ...ledger.books.installmentAllocations,
                docOf<"installmentAllocations">({ ...envelope("alloc1"), ...row.fields }),
            ],
        };
        const [view] = planViews({ ...ledger, books });
        expect(view?.rows.map((each) => each.status)).toStrictEqual(["paid", "unpaid", "unpaid"]);
        expect([view?.paid, view?.left, view?.next?.id]).toStrictEqual([100, 200, "i2"]);
    });
});
