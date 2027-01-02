import { useDeletedEntryIds, useEntriesById } from "@/data/email-entries";
import { useReviewQueue } from "@/data/review-queue";
import type { Database } from "@/db/client";
import { bankEmailReview } from "@/domain/bank-email-review";
import { useBankEmailQuestions, useBankEmailSources } from "@/hooks/use-bank-emails";

/** What the emails still ask, and the entries they ask about. */
export function useOpenQuestions(db: Database) {
    const asked = useBankEmailQuestions();
    const ids = asked.flatMap((question) => (question.entryId === null ? [] : [question.entryId]));
    const entries = useEntriesById(db, ids);
    const deleted = useDeletedEntryIds(db, ids);
    // The server asks nothing about a deleted entry either, once it hears of it.
    const questions = asked.filter((question) => question.entryId === null || !deleted.has(question.entryId));
    return { entries, questions };
}

export function useBankEmailReview(db: Database) {
    const { entries, questions } = useOpenQuestions(db);
    return bankEmailReview(questions, useReviewQueue(db), useBankEmailSources(), entries);
}
