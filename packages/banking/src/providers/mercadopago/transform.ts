import * as Schema from "effect/Schema";

import type { BankTransaction } from "../../provider";
import type { MercadoPagoPayment } from "./api";

export type Direction = "paid" | "received";

export const MovementKind = Schema.Literals(["qr", "received", "card", "sent", "refund", "other"]);
export type MovementKind = typeof MovementKind.Type;

export interface Movement {
    readonly kind: MovementKind;
    readonly tx: BankTransaction;
}

const BRAND = "Mercado Pago";
const BRAND_ALONE = /^(?:merpago|mercado\s*pago)$/i;
const BRAND_PREFIX = /^(?:merpago|mercado\s*pago|mp)\s*\*\s*/i;
// Topping up the balance and checking a card move no money in or out.
const NOT_MOVEMENTS: ReadonlySet<string> = new Set(["account_fund", "card_validation"]);
const FILED: ReadonlySet<string> = new Set(["approved", "refunded"]);
const UNDONE: ReadonlySet<string> = new Set(["cancelled", "charged_back"]);
const CARDS: ReadonlySet<string> = new Set(["credit_card", "debit_card", "prepaid_card"]);
const IN_PERSON = /qr|instore/i;

const instantOf = (value: string | null | undefined): number | null => {
    const at = Date.parse(value ?? "");
    return Number.isNaN(at) ? null : at;
};

export const updatedAtOf = (payment: MercadoPagoPayment): number | null => instantOf(payment.date_last_updated);

// On money received the descriptor is the person's own shop, so it cannot say what the entry is.
const nameOf = (
    { additional_info, description, statement_descriptor }: MercadoPagoPayment,
    direction: Direction
): string => {
    const merchant = direction === "paid" ? statement_descriptor?.trim().replace(BRAND_PREFIX, "") : null;
    const titles = additional_info?.items?.map((item) => item?.title) ?? [];
    return (
        [merchant, description, ...titles]
            .map((name) => name?.replaceAll(/\s+/g, " ").trim() ?? "")
            .find((name) => name !== "" && !BRAND_ALONE.test(name)) ?? BRAND
    );
};

const kindOf = (payment: MercadoPagoPayment, direction: Direction): MovementKind => {
    if (direction === "received") {
        return "received";
    }
    if (payment.operation_type === "money_transfer") {
        return "sent";
    }
    if (payment.operation_type === "pos_payment" || IN_PERSON.test(payment.point_of_interaction?.type ?? "")) {
        return "qr";
    }
    return CARDS.has(payment.payment_type_id ?? "") ? "card" : "other";
};

/**
 * What one payment files. `direction` is the search that listed it: the payer on a
 * payment the user made is usually somebody else's id.
 */
export const movementsOf = (
    payment: MercadoPagoPayment,
    {
        accountId,
        decimalsFor,
        direction,
    }: {
        readonly accountId: string;
        // The ledger's own, because it turns the minor units back into an amount with it.
        readonly decimalsFor: (currency: string) => number;
        readonly direction: Direction;
    }
): readonly Movement[] => {
    const undone = UNDONE.has(payment.status);
    if (NOT_MOVEMENTS.has(payment.operation_type ?? "") || !(undone || FILED.has(payment.status))) {
        return [];
    }
    const madeAt = instantOf(payment.date_approved) ?? instantOf(payment.date_created) ?? updatedAtOf(payment);
    if (madeAt === null) {
        return [];
    }
    const minor = (amount: number) => Math.round(amount * 10 ** decimalsFor(payment.currency_id));
    const details = payment.transaction_details;
    const moved = direction === "paid" ? details?.total_paid_amount : details?.net_received_amount;
    // Zero says nothing was settled yet or that a refund took it all back, never that the payment was free.
    const amount = minor(moved != null && moved > 0 ? moved : payment.transaction_amount);
    const sign = direction === "paid" ? -1 : 1;
    // Scoped by direction, so a payment both searches list stays two opposite entries instead of flipping one.
    const id = `${direction}:${payment.id}`;
    const base = { accountId, currency: payment.currency_id, description: nameOf(payment, direction) };
    const movement = (
        key: string,
        kind: MovementKind,
        amountMinor: number,
        transactedAt: number,
        isVoid = undone
    ): Movement => ({
        kind,
        tx: { ...base, amountMinor, id: key, status: isVoid ? "void" : "posted", transactedAt },
    });

    const listed = (payment.refunds ?? []).filter((refund) => refund !== null);
    const stands = ({ status }: (typeof listed)[number]) => status == null || status === "approved";
    const fullAmount = payment.status === "refunded" ? payment.transaction_amount : 0;
    const refunded = minor(payment.transaction_amount_refunded ?? fullAmount);
    // Never more than was filed: a coupon or a fee leaves a full refund larger than what moved.
    let left = amount;
    const giveBack = (wanted: number) => {
        const given = Math.min(Math.max(wanted, 0), left);
        left -= given;
        return -sign * given;
    };
    const refunds = listed.map((refund) =>
        movement(
            `${id}:refund:${refund.id}`,
            "refund",
            stands(refund) ? giveBack(minor(refund.amount)) : 0,
            instantOf(refund.date_created) ?? updatedAtOf(payment) ?? madeAt,
            undone || !stands(refund)
        )
    );
    // A refund the payment counts but does not list. It is voided once the list names it or the count drops, so it is
    // neither counted twice nor left behind when the refund is reversed.
    const unlisted = refunded - listed.filter(stands).reduce((sum, refund) => sum + minor(refund.amount), 0);
    if (refunded > 0 || undone || listed.length > 0) {
        refunds.push(
            movement(
                `${id}:refunded`,
                "refund",
                giveBack(unlisted),
                updatedAtOf(payment) ?? madeAt,
                undone || unlisted <= 0
            )
        );
    }
    return [movement(id, kindOf(payment, direction), sign * amount, madeAt), ...refunds];
};
