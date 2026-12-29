import { decimalsFor } from "./currency";
import type { FreePayment } from "./installment-books";
import { draftSchedule, EVERY_OPTIONS, newInstallmentDraft, overPrice, paidBeforeCount } from "./installment-draft";
import type { EveryOption, InstallmentDraft } from "./installment-draft";
import { generateSchedule } from "./installments";
import type { ScheduledInstallment } from "./installments";
import { DAY_MS } from "./ledger-zone";
import { roundMoney } from "./round";
import { DEVICE_ZONE } from "./zoned-calendar";
import type { LedgerZone } from "./zoned-calendar";

export interface PurchaseChoices {
    count: number;
    currency: string;
    /** Null while each installment is the price split evenly. */
    each: number | null;
    edits?: InstallmentDraft["edits"];
    every: EveryOption;
    /** Null while it is one interval after the purchase. */
    firstDue: Date | null;
    /** Installments 1..k the person said are paid. One past due and left out of these stays owed. */
    paidBefore?: number;
    price: number;
    purchaseDay: Date;
    upfront: number;
}

/** The schedule a new purchase in installments shows and saves. */
export function planPurchase(
    {
        count,
        currency,
        each,
        edits = {},
        every,
        firstDue,
        paidBefore = 0,
        price,
        purchaseDay,
        upfront,
    }: PurchaseChoices,
    zone: LedgerZone = DEVICE_ZONE
) {
    const draft = {
        ...newInstallmentDraft(null),
        count,
        each,
        edits,
        every,
        firstDue,
        paidBefore,
        upfront: { amount: upfront },
    };
    const schedule = price > 0 ? draftSchedule(draft, price, purchaseDay, currency, zone) : null;
    const installments = schedule?.filter((row) => row.sequence > 0) ?? [];
    const paid = schedule ? paidBeforeCount(draft, schedule) : 0;
    // A typed amount that overshoots already reads as over the price.
    const upfrontTooHigh = price > 0 && schedule === null && each === null && upfront >= price;
    const settled = installments.slice(0, paid).reduce((sum, row) => sum + row.amount, 0);
    const [fallback] = generateSchedule(
        {
            amount: { each: 1 },
            count: 1,
            currency,
            firstDue: firstDue ?? undefined,
            interval: EVERY_OPTIONS[every],
            purchaseDay,
        },
        zone
    );
    return {
        ahead: installments.slice(paid),
        // No schedule because an installment would be zero: typed as 0, or too small a price to give each a cent.
        eachTooSmall: price > 0 && schedule === null && !upfrontTooHigh,
        firstDue: installments[0]?.dueDate ?? fallback?.dueDate ?? purchaseDay,
        over: schedule ? overPrice(schedule, price, currency) : 0,
        paidBefore: paid,
        paidNow: upfront + settled,
        schedule,
        split: each === null ? (installments[0]?.amount ?? null) : null,
        total: schedule?.reduce((sum, row) => sum + row.amount, 0) ?? 0,
        upfrontTooHigh,
    };
}

export interface PaidPart {
    amount: number;
    date: number;
}

/** What was paid by the time a purchase is recorded: the upfront, then each installment confirmed, with its fee. */
export function paidParts(
    schedule: readonly ScheduledInstallment[],
    {
        at,
        fees = [],
        paidBefore,
        purchasedAt,
    }: {
        at: number;
        fees?: readonly { amount: number; sequence: number }[];
        paidBefore: number;
        purchasedAt: number;
    }
): PaidPart[] {
    return schedule
        .filter((row) => row.sequence <= paidBefore)
        .sort((a, b) => a.sequence - b.sequence)
        .map((row) => ({
            amount: fees.reduce((sum, fee) => (fee.sequence === row.sequence ? sum + fee.amount : sum), row.amount),
            // Something paid ahead of its due day was not paid in the future.
            date: row.sequence === 0 ? purchasedAt : Math.min(row.dueDate.getTime(), at),
        }));
}

type Payment = Pick<FreePayment, "date" | "free" | "transferId">;

/** Pairs each paid part with the closest payment of exactly its amount. */
function exactPairs(
    parts: readonly PaidPart[],
    payments: readonly Payment[],
    currency: string,
    within = Number.POSITIVE_INFINITY
) {
    const decimals = decimalsFor(currency);
    const taken = new Map<number, Payment>();
    const left = new Set(payments);
    for (const [index, part] of parts.entries()) {
        const amount = roundMoney(part.amount, decimals);
        const [closest] = [...left]
            .filter(
                (payment) =>
                    roundMoney(payment.free, decimals) === amount && Math.abs(payment.date - part.date) <= within
            )
            .sort((a, b) => Math.abs(a.date - part.date) - Math.abs(b.date - part.date));
        if (closest) {
            taken.set(index, closest);
            left.delete(closest);
        }
    }
    return { left: [...left], taken };
}

// Further from its due day, an equal amount is more likely another bill.
const SUGGESTED_WITHIN = 10 * DAY_MS;

/** The recorded payments that look like the paid parts, to suggest before anyone picks. */
export const matchingPayments = (
    parts: readonly PaidPart[],
    payments: readonly Payment[],
    currency: string
): string[] =>
    [...exactPairs(parts, payments, currency, SUGGESTED_WITHIN).taken.values()].map((payment) => payment.transferId);

/**
 * Splits what was paid between payments the ledger already has, which are linked, and the rest, which was paid outside
 * it. A linked payment never counts for more than what is still free on it.
 */
export function settleParts(parts: readonly PaidPart[], payments: readonly Payment[], currency: string) {
    const decimals = decimalsFor(currency);
    const { left, taken } = exactPairs(parts, payments, currency);
    const linked = [...taken.values()].map((payment) => ({ amount: payment.free, transferId: payment.transferId }));
    const open = parts.filter((_, index) => !taken.has(index)).map((part) => ({ ...part }));
    for (const payment of left.sort((a, b) => a.date - b.date)) {
        let { free } = payment;
        for (const part of open) {
            const used = Math.min(free, part.amount);
            part.amount = roundMoney(part.amount - used, decimals);
            free = roundMoney(free - used, decimals);
        }
        const amount = roundMoney(payment.free - free, decimals);
        if (amount > 0) {
            linked.push({ amount, transferId: payment.transferId });
        }
    }
    return { linked, outside: open.filter((part) => part.amount > 0) };
}
