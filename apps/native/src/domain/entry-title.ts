import type { TranslateFn } from "@/i18n/context";

interface TitledEntry {
    categoryName?: string | null;
    feeForId?: string | null;
    income: boolean;
    note: string;
    transferId?: string | null;
}

/**
 * Some rows have no note and no category: a debt payment turned back into an entry, the fee of a transfer found in
 * bank emails, and an assistant's import without a merchant.
 */
export function entryTitle(entry: TitledEntry, t: TranslateFn): string {
    const named = entry.note.trim() || entry.categoryName?.trim();
    if (named) {
        return named;
    }
    if (entry.income) {
        return t("common.income");
    }
    return t((entry.feeForId ?? entry.transferId) == null ? "common.expense" : "transfers.field.fee");
}
