import { decimalsFor } from "@outlayr/money/currency";
import type { parseReceipt } from "@outlayr/money/receipt";
import { roundMoney } from "@outlayr/money/round";

export function receiptTotalOf(receipt: NonNullable<ReturnType<typeof parseReceipt>>) {
    const items = receipt.items.reduce((sum, item) => sum + item.price, 0);
    return (receipt.subtotal ?? items) + (receipt.tax ?? 0) + (receipt.tip ?? 0);
}

export function receiptMatches(
    amount: number,
    currency: string,
    receipt: NonNullable<ReturnType<typeof parseReceipt>>
) {
    return roundMoney(receiptTotalOf(receipt), decimalsFor(currency)) === roundMoney(amount, decimalsFor(currency));
}
