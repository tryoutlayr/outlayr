import { decimalsFor } from "@outlayr/money/currency";

import { parseAmount } from "@/lib/account-writes";
import type { noticedCommits, UndoCopy } from "@/lib/commit-notices";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { allocatedPayment, feeRows, outsidePayment } from "@/lib/installment-writes";
import type { CommitRow } from "@/lib/ledger-committer";
import { reachesOpening } from "@/lib/light-views";
import { createdTransfer, newTransferInput, newTransferProblem, pinnedArrival } from "@/lib/transfer-create";
import type { NewTransferValues } from "@/lib/transfer-create";

import type { InstallmentView, PlanView } from "./model";

interface Source {
    currency: string;
    id: string;
}

export type PayProblem = "amount" | "date" | "over" | "rateMissing";

interface PayDraft {
    amount: number;
    date: number;
    fee: { amount: number; changed: boolean; note: string };
    owed: number;
    paid: { transferId: string } | null;
    source: Source | null;
    target: InstallmentView | null;
    values: NewTransferValues;
    view: PlanView;
}

function payRows(
    current: Ledger,
    { amount, date, fee, owed, paid, source, target, values, view }: PayDraft,
    at: number
): { problem: PayProblem } | { rows: CommitRow[] } {
    if (!(amount > 0)) {
        return { problem: "amount" };
    }
    if (amount > owed) {
        return { problem: "over" };
    }
    const rows = target && fee.changed ? feeRows(current, view, target.id, fee, at) : [];
    if (paid !== null) {
        return {
            rows: [...rows, allocatedPayment(view, { amount, transferId: paid.transferId }, crypto.randomUUID(), at)],
        };
    }
    if (source === null) {
        return { rows: [...rows, outsidePayment(current.books, view, { amount, date }, crypto.randomUUID(), at)] };
    }
    const found = newTransferProblem(current, values);
    const draft = newTransferInput(current, values);
    if (found === "rateMissing" || found === "date") {
        return { problem: found };
    }
    if (found !== null || draft === null) {
        return { problem: "amount" };
    }
    const transfer = { ...draft, date: new Date(date), installmentPlanId: view.id };
    return { rows: [...rows, ...createdTransfer(current, crypto.randomUUID(), transfer, at)] };
}

export function savePayment(
    current: Ledger,
    draft: PayDraft,
    at: number,
    {
        committer,
        copy,
        strand,
    }: {
        committer: Pick<ReturnType<typeof noticedCommits>, "commitWithUndo">;
        copy: UndoCopy;
        strand: () => void;
    }
) {
    const result = payRows(current, draft, at);
    if ("problem" in result) {
        return result;
    }
    if (reachesOpening(current, result.rows)) {
        strand();
    }
    // Coverage is derived, so the payment and every fee change must share one rollback.
    return committer.commitWithUndo(result.rows, copy);
}

export function transferValues(
    ledger: Ledger,
    {
        amount,
        dateText,
        leaves,
        source,
        view,
    }: {
        amount: number | null;
        dateText: string;
        leaves: number | null | undefined;
        source: Source | null;
        view: PlanView;
    }
) {
    const amountText = amount === null ? "" : amount.toFixed(decimalsFor(view.currency));
    const bare: NewTransferValues = {
        arrivedByHand: false,
        arrivedText: "",
        dateText,
        feeText: "",
        fromId: source?.id ?? null,
        handRate: null,
        note: "",
        sentText: amountText,
        toId: view.account.id,
    };
    if (source === null || source.currency === view.currency) {
        return { leaves: null, values: bare };
    }
    const market = amount !== null && amount > 0 ? pinnedArrival(ledger, bare, amount).sentText : "";
    const marketAmount = market ? parseAmount(market, decimalsFor(source.currency)) : null;
    const shown = leaves === undefined ? marketAmount : leaves;
    return {
        leaves: shown,
        values: {
            ...bare,
            arrivedByHand: leaves !== undefined,
            arrivedText: amountText,
            sentText: shown === null ? "" : shown.toFixed(decimalsFor(source.currency)),
        },
    };
}
