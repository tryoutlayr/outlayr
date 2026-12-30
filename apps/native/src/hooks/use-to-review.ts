import { useReviewCount, useReviewQueue } from "@/data/review-queue";
import type { Database } from "@/db/client";

import { useBankEmailQuestions } from "./use-bank-emails";

/** What waits for review, each thing once: a bank email's question stands in for the entry it asks about. */
export function useToReview(db: Database) {
    const questions = useBankEmailQuestions();
    const asked = new Set(questions.map((question) => question.entryId));
    return { questions, rows: useReviewQueue(db).filter((row) => !asked.has(row.id)) };
}

export function useToReviewCount(db: Database): number {
    const questions = useBankEmailQuestions();
    const asked = questions.flatMap(({ entryId }) => (entryId === null ? [] : [entryId]));
    return questions.length + useReviewCount(db, asked);
}
