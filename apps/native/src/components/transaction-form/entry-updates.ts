import type { Transaction } from "@/data/transactions-core";

import type { TransactionFormValues } from "./form-values";

export type EntryField = keyof TransactionFormValues | "details" | "identity";

// Each group is one edit. Typing into the inline merchant, for example, leaves merchantSeed pristine.
const groups = [
    [["accountId"], ["account"]],
    [["amount", "currency"], ["amount"]],
    [["categoryId"], ["category", "pendingCategory"]],
    [["currency"], ["txCurrency"]],
    [["date"], ["date"]],
    [["details"], ["details"]],
    [["exchangeRate", "currency"], ["rateEntry"]],
    [["exchangeRateType", "currency"], ["exchangeRateType"]],
    [["imageUri", "imageColor", "customColor", "icon", "emoji"], ["identity"]],
    [["income"], ["income"]],
    [["note"], ["merchant", "merchantSeed"]],
    [["paidVia"], ["paidVia"]],
    [["recurringCoefficient"], ["coefficient"]],
    [["recurringEndDate"], ["endDate", "hasEndDate"]],
    [["recurringType"], ["recurringType", "isSubscription"]],
    [["reminderLeadDays"], ["leadDays"]],
    [["uncleared"], ["uncleared"]],
] as const satisfies readonly [readonly (keyof Transaction)[], readonly EntryField[]][];

const MONEY: readonly EntryField[] = ["amount", "txCurrency", "rateEntry", "exchangeRateType"];

type Row = Pick<Transaction, (typeof groups)[number][0][number] | "updatedAt">;

export function entryUpdates(previous: Row, incoming: Row, version: number | null, edited: ReadonlySet<string>) {
    if (version === null || incoming.updatedAt.getTime() <= version) {
        return null;
    }
    const fields = new Set<EntryField>();
    // An amount means nothing without its currency and rate, so one edited money field holds back the rest.
    const moneyEdited = MONEY.some((field) => edited.has(field));
    for (const [columns, targets] of groups) {
        const changed = columns.some((column) => previous[column]?.valueOf() !== incoming[column]?.valueOf());
        const held = targets.some((field) => edited.has(field) || (moneyEdited && MONEY.includes(field)));
        if (changed && !held) {
            for (const field of targets) {
                fields.add(field);
            }
        }
    }
    return fields;
}
