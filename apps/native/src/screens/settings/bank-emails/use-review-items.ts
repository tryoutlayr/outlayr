import { useEntriesById } from "@/data/email-entries";
import { useReviewQueue } from "@/data/review-queue";
import type { Database } from "@/db/client";
import { bankEmailReview } from "@/domain/bank-email-review";
import { useBankEmailQuestions, useBankEmailSources } from "@/hooks/use-bank-emails";

export function useBankEmailReview(db: Database) {
    const questions = useBankEmailQuestions();
    const entries = useEntriesById(
        db,
        questions.flatMap((question) => (question.entryId === null ? [] : [question.entryId]))
    );
    return bankEmailReview(questions, useReviewQueue(db), useBankEmailSources(), entries);
}
