import { planStandings } from "@outlayr/money/installment-books";
import { editedPlan, planLayout, totalAfter } from "@outlayr/money/installment-edit";
import type { PlanEditProblem, PlanLayout } from "@outlayr/money/installment-edit";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { nextRow } from "./account-writes";
import type { Ledger } from "./dashboard-series-ledger";
import type { CommitRow } from "./ledger-committer";

type PlanLedger = Pick<Ledger, "books" | "offsetAt">;
type Purchase = Ledger["books"]["transactions"][number];

// The calendar falls back to the browser's clock without a name, and the ledger only keeps its offsets.
export const zoneOfLedger = ({ offsetAt }: Pick<Ledger, "offsetAt">): LedgerZone => ({ offsetAt, timeZone: "ledger" });

/** The live plan a purchase was bought on, with its installments under their stored ids and sequences. */
export function planOfPurchase({ books }: Pick<Ledger, "books">, purchaseId: string, at: number) {
    const plan = books.installmentPlans.find((row) => row.deletedAt === null && row.transactionId === purchaseId);
    return plan === undefined
        ? null
        : (planStandings({ ...books, installmentPlans: [plan] }, at).find((each) => each.plan === plan) ?? null);
}

type PlanEntry = NonNullable<ReturnType<typeof planOfPurchase>>;

/** What a plan becomes once its purchase costs `amount`, laid out again by `layout` or over the dates it has. */
export function editPlan(
    ledger: Pick<Ledger, "offsetAt">,
    { account, plan, standing }: PlanEntry,
    purchase: Pick<Purchase, "amount" | "currency">,
    { amount, layout }: { amount: number; layout?: PlanLayout }
) {
    const { currency } = account;
    const zone = zoneOfLedger(ledger);
    const from = { amount: purchase.amount, currency: purchase.currency ?? currency };
    const price = totalAfter(standing.rows, from, amount, currency);
    return editedPlan(
        plan.localId,
        standing.rows,
        { ...(layout ?? planLayout(standing.rows, zone)), price },
        currency,
        zone
    );
}

/**
 * The installment rows that keep a plan in step with its purchase: `layout` lays the pending ones out again, and a
 * new `amount` alone spreads over the same installments and dates. The caller commits them with the purchase.
 */
export function planRows(
    ledger: PlanLedger,
    purchase: Purchase,
    { amount, layout }: { amount: number; layout?: PlanLayout },
    at: number
): { problem: PlanEditProblem } | { rows: CommitRow[] } {
    const { books } = ledger;
    const entry = planOfPurchase(ledger, purchase.localId, at);
    if (entry === null || entry.standing.rows.length === 0 || (layout === undefined && amount === purchase.amount)) {
        return { rows: [] };
    }
    const planId = entry.plan.localId;
    const edited = editPlan(ledger, entry, purchase, { amount, layout });
    if ("problem" in edited) {
        return edited;
    }
    const stored = new Map(books.installments.map((row) => [row.localId, row]));
    const dropped = new Set(edited.dropped);
    return {
        rows: [
            ...edited.rows.map(({ amount: due, dueDate, id, sequence }): CommitRow => {
                const doc = stored.get(id);
                // Every row opens a new era, the paid ones too, so a stale edit or delete from another device cannot
                // land among them and stop the plan adding up to its price.
                return {
                    deletedAt: null,
                    fields: { amount: due, dueDate: dueDate.getTime(), planId, sequence },
                    localId: id,
                    restoredAt: Math.max(at, Math.max(doc?.deletedAt ?? 0, doc?.restoredAt ?? 0) + 1),
                    table: "installments",
                    updatedAt: Math.max(at, (doc?.updatedAt ?? 0) + 1),
                };
            }),
            ...books.transactions
                .filter((row) => row.deletedAt === null && row.installmentId != null && dropped.has(row.installmentId))
                .map((row) =>
                    nextRow("transactions", row, { accountId: row.accountId ?? null, installmentId: edited.feesTo }, at)
                ),
            ...books.installments
                .filter((row) => dropped.has(row.localId))
                .map((row) => nextRow("installments", row, { deletedAt: at }, at)),
        ],
    };
}
