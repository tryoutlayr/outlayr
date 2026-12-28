import { planStandings } from "@outlayr/money/installment-books";
import { editedPlan, followedTotal, planLayout, totalAfter } from "@outlayr/money/installment-edit";
import type { PlanEditProblem, PlanLayout } from "@outlayr/money/installment-edit";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";

import { nextRow, ratesLookup } from "./account-writes";
import type { Ledger } from "./dashboard-series-ledger";
import type { CommitRow } from "./ledger-committer";

type PlanLedger = Pick<Ledger, "books" | "offsetAt">;
type Purchase = Ledger["books"]["transactions"][number];

// The calendar falls back to the browser's clock without a name, and the ledger only keeps its offsets.
export const zoneOfLedger = ({ offsetAt }: Pick<Ledger, "offsetAt">): LedgerZone => ({ offsetAt, timeZone: "ledger" });

/** The live plan a purchase was bought on, with its installments under their stored ids and sequences. */
export function planOfPurchase({ books }: Pick<Ledger, "books">, purchaseId: string, at: number) {
    const plan = books.installmentPlans.find((row) => row.deletedAt === null && row.transactionId === purchaseId);
    // Over every plan, not this one alone: a transfer split between plans pays the earlier ones first.
    return plan === undefined ? null : (planStandings(books, at).find((each) => each.plan === plan) ?? null);
}

/** A purchase as it is about to be saved, with the USD it freezes at. */
export type PurchasePrice = Parameters<typeof followedTotal>[3];

type PlanEntry = NonNullable<ReturnType<typeof planOfPurchase>>;

/** What a plan becomes once its purchase costs `amount` in the currency it has, laid out again by `layout`. */
export function editPlan(
    ledger: Pick<Ledger, "offsetAt">,
    entry: PlanEntry,
    purchase: Pick<Purchase, "amount" | "currency">,
    { amount, layout }: { amount: number; layout: PlanLayout }
) {
    const { currency } = entry.account;
    const from = { amount: purchase.amount, currency: purchase.currency ?? currency };
    return laidOut(ledger, entry, totalAfter(entry.standing.rows, from, amount, currency), layout);
}

function laidOut(
    ledger: Pick<Ledger, "offsetAt">,
    { account: { currency }, plan, standing }: PlanEntry,
    price: number,
    layout: PlanLayout | undefined
) {
    const zone = zoneOfLedger(ledger);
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
 * new `price` alone spreads over the same installments and dates. The caller commits them with the purchase.
 */
export function planRows(
    ledger: PlanLedger,
    purchase: Purchase,
    price: PurchasePrice,
    layout: PlanLayout | undefined,
    at: number
): { problem: PlanEditProblem | { kind: "no-rate" } } | { rows: CommitRow[] } {
    const { books } = ledger;
    const entry = planOfPurchase(ledger, purchase.localId, at);
    // A purchase stored without a currency is in the one its editor shows.
    const previous = { amount: purchase.amount, currency: purchase.currency ?? price.currency };
    const repriced = price.amount !== previous.amount || price.currency !== previous.currency;
    if (entry === null || entry.standing.rows.length === 0 || (layout === undefined && !repriced)) {
        return { rows: [] };
    }
    const planId = entry.plan.localId;
    const total = Effect.runSync(
        followedTotal(ratesLookup(books), entry.standing.rows, previous, price, entry.account.currency)
    );
    if (total === null) {
        return { problem: { kind: "no-rate" } };
    }
    const edited = laidOut(ledger, entry, total, layout);
    if ("problem" in edited) {
        return edited;
    }
    const stored = new Map(books.installments.map((row) => [row.localId, row]));
    const dropped = new Set(edited.dropped);
    return {
        rows: [
            ...edited.rows.map(({ amount: due, dueDate, id, sequence }): CommitRow => {
                const doc = stored.get(id);
                // Every row opens a new era, the paid ones too, so a stale edit or an earlier delete from another
                // device cannot land among them and stop the plan adding up to its price.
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
