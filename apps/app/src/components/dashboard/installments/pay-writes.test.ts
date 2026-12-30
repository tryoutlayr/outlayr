import { DbClient } from "@tanstack/react-db";
import { expect, it } from "vite-plus/test";

import { noticedCommits } from "@/lib/commit-notices";
import { prepareLedger } from "@/lib/dashboard-series-ledger";
import { ledgerDependencies } from "@/lib/db";
import { freePlanPayments } from "@/lib/installment-allocations";
import { ledgerCommitter } from "@/lib/ledger-committer";
import { ledgerBooks, preloadLedger } from "@/lib/ledger-db";
import { fakeConvex, pulled } from "@/lib/test-convex";
import { accountRow, installmentPlanRow, installmentRow, transactionRow, transferRow } from "@/lib/test-ledger";

import { planViews } from "./model";
import { savePayment, transferValues } from "./pay-writes";

const now = Date.parse("2026-12-19T12:00:00Z");
const source = { currency: "USD", id: "checking" };

it.each([
    { method: "transfer", before: 0, fee: 10 },
    { method: "outside", before: 5, fee: 10 },
    { method: "existing", before: 5, fee: 0 },
])(
    "undo restores both installments and their fees after a partial $method payment",
    async ({ method, before, fee }) => {
        const rows = [
            pulled("accounts", "card", 1, { fields: accountRow({ localId: "card", kind: "liability" }) }),
            pulled("accounts", source.id, 2, { fields: accountRow({ localId: source.id, kind: "asset" }) }),
            pulled("installmentPlans", "plan", 3, {
                fields: installmentPlanRow({ localId: "plan", accountId: "card" }),
            }),
            ...[1, 2].map((sequence) =>
                pulled("installments", String(sequence), sequence + 3, {
                    fields: installmentRow({
                        localId: String(sequence),
                        planId: "plan",
                        amount: 100,
                        dueDate: Date.UTC(2026, 10 + sequence, 15),
                        sequence,
                    }),
                })
            ),
            pulled("transfers", "previous", 6, {
                fields: transferRow({
                    localId: "previous",
                    fromAccountId: source.id,
                    toAccountId: "card",
                    date: now,
                    fromAmount: 150,
                    toAmount: 150,
                }),
            }),
        ];
        if (before) {
            rows.push(
                pulled("transactions", "fee", 7, {
                    fields: transactionRow({
                        localId: "fee",
                        accountId: "card",
                        installmentId: "1",
                        amount: before,
                        amountUsd: before,
                        date: now,
                    }),
                })
            );
        }
        const db = new DbClient(ledgerDependencies(fakeConvex({ rows }), null));
        await preloadLedger(db);
        const read = () => prepareLedger(ledgerBooks(db), now);
        const initial = read();
        const [view] = planViews(initial);
        if (!view?.next) {
            throw new Error("Missing installment");
        }
        const amount = 150;
        const { values } = transferValues(initial, {
            amount,
            dateText: "2026-12-19T12:00",
            leaves: undefined,
            source,
            view,
        });
        const actions: (() => void)[] = [];
        const committer = noticedCommits(ledgerCommitter(db, undefined), {
            holdMs: 6000,
            show: (notice) => {
                if (notice.onUndo) {
                    actions.push(notice.onUndo);
                }
                return () => undefined;
            },
        });
        const result = savePayment(
            initial,
            {
                amount,
                date: now,
                fee: { amount: fee, changed: true, note: "Late fee" },
                owed: view.left + fee - before,
                paid: method === "existing" ? { transferId: "previous" } : null,
                source: method === "transfer" ? source : null,
                target: view.next,
                values,
                view,
            },
            now,
            { committer, copy: { text: "Paid", failed: "Failed" }, strand: () => undefined }
        );
        if ("problem" in result) {
            throw new Error(result.problem);
        }
        expect(planViews(read())[0]?.rows).toMatchObject([
            { covered: 100 + fee, fee, remaining: 0 },
            { covered: 50 - fee, remaining: 50 + fee },
        ]);
        if (method === "existing") {
            expect(freePlanPayments(ledgerBooks(db), view.id, now)).toHaveLength(0);
        }
        actions[0]?.();
        expect(ledgerBooks(db)).toStrictEqual(initial.books);
        expect(planViews(read())).toStrictEqual([view]);
    }
);
