import { decimalsFor } from "@outlayr/money/currency";

import { readTyped } from "@/lib/typed-amount";

export function expenseAmount(text: string, currency: string, locale: string) {
    const decimals = decimalsFor(currency);
    const amount = readTyped(text, decimals, locale)?.amount;
    if (!amount || amount > Number.MAX_SAFE_INTEGER / 10 ** decimals) {
        return null;
    }
    return amount;
}

export function parseQuickExpense(text: string, currency: string, locale: string) {
    const line = text.trim();
    const split = line.lastIndexOf(" ");
    const note = line.slice(0, split).trim();
    // Refuse a second figure instead of turning "1 200" into a 200 expense.
    if (split < 1 || !/\p{L}/u.test(note) || /(?:^|\s)[\d.,'+-]+$/u.test(note)) {
        return null;
    }
    const amountText = line.slice(split + 1);
    const amount = expenseAmount(amountText, currency, locale);
    return amount === null ? null : { amount, amountText, note };
}
