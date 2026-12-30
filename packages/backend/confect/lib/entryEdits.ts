import * as Effect from "effect/Effect";

import type { TransactionsDoc } from "../_generated/docs";
import { DatabaseReader } from "../_generated/services";
import installmentPlansTable from "../_generated/tables/installmentPlans";
import transactionAttachmentsTable from "../_generated/tables/transactionAttachments";
import transactionPhotosTable from "../_generated/tables/transactionPhotos";
import transactionsTable from "../_generated/tables/transactions";
import transactionSplitsTable from "../_generated/tables/transactionSplits";
import transactionTagsTable from "../_generated/tables/transactionTags";

// A dependent row proves the entry was shaped after filing, and more than this many is not worth reading to know.
const DEPENDENT_ROWS = 4;
// A survey that cannot read every row it needs refuses every suggestion, so this bounds the damage one page can do.
const CARD_PAYMENT_READS = 300;

export interface SurveyReads {
    exhausted: boolean;
    reads: number;
}

export const surveyRead = (reads: SurveyReads) => {
    reads.reads += 1;
    if (reads.reads > CARD_PAYMENT_READS) {
        reads.exhausted = true;
    }
    return !reads.exhausted;
};

// Splits, tags, attachments, photos and installment plans never bump the parent's updatedAt, so a row can carry
// one while its stamp still matches. A child fee transaction is the same story from the other side.
export const editedLocally = Effect.fn("EntryEdits.editedLocally")(function* editedLocally(
    userId: string,
    row: TransactionsDoc,
    reads: SurveyReads
) {
    if (row.imageKey !== null) {
        return true;
    }
    const reader = yield* DatabaseReader;
    const found = (rows: readonly { deletedAt: number | null }[]) =>
        rows.length >= DEPENDENT_ROWS || rows.some((candidate) => candidate.deletedAt === null);
    if (
        !surveyRead(reads) ||
        found(
            yield* reader
                .table(transactionSplitsTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", row.localId))
                .take(DEPENDENT_ROWS)
        )
    ) {
        return true;
    }
    if (
        !surveyRead(reads) ||
        found(
            yield* reader
                .table(transactionTagsTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", row.localId))
                .take(DEPENDENT_ROWS)
        )
    ) {
        return true;
    }
    if (
        !surveyRead(reads) ||
        found(
            yield* reader
                .table(transactionAttachmentsTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", row.localId))
                .take(DEPENDENT_ROWS)
        )
    ) {
        return true;
    }
    if (
        !surveyRead(reads) ||
        found(
            yield* reader
                .table(transactionPhotosTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", row.localId))
                .take(DEPENDENT_ROWS)
        )
    ) {
        return true;
    }
    if (
        !surveyRead(reads) ||
        found(
            yield* reader
                .table(installmentPlansTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", row.localId))
                .take(DEPENDENT_ROWS)
        )
    ) {
        return true;
    }
    return (
        !surveyRead(reads) ||
        found(
            yield* reader
                .table(transactionsTable)
                .index("by_user_and_feeForId", (q) => q.eq("userId", userId).eq("feeForId", row.localId))
                .take(DEPENDENT_ROWS)
        )
    );
});

// The era a restore opens: past the tombstone it lifts, even when this clock is behind the one that deleted it.
export const restoreStamp = (row: { deletedAt: number | null; restoredAt?: number | null }, now: number) =>
    Math.max(now, Math.max(row.deletedAt ?? 0, row.restoredAt ?? 0) + 1);
