import { useQuery } from "@tanstack/react-query";
import { useMatch } from "@tanstack/react-router";
import { useContext } from "react";

import { moveQuestionsQuery } from "@/lib/account-state";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { heldQuestions } from "@/lib/email-questions";

import { DashboardContext } from "./dashboard";

export function reviewIdsOf(ledger: Ledger) {
    const ids = new Set<string>();
    for (const row of ledger.books.transactions) {
        if (row.unreviewed && row.deletedAt === null && row.date <= ledger.now && !row.feeForId && !row.transferId) {
            ids.add(row.localId);
        }
    }
    return ids;
}

export function useReviewCount() {
    const ledger = useContext(DashboardContext)?.ledger;
    const personal = useMatch({
        from: "/_account/_app",
        select: (match) => (match.loaderData?.profileId ?? null) === null,
        shouldThrow: false,
    });
    const { data: questions } = useQuery(moveQuestionsQuery);
    if (ledger?.opening !== null) {
        return null;
    }
    const review = reviewIdsOf(ledger);
    if (!personal || !questions) {
        return review.size;
    }
    const held = heldQuestions(questions, ledger);
    for (const { entryId } of questions) {
        if (entryId !== null) {
            review.add(entryId);
        }
    }
    return review.size + held.filter(({ entryId }) => entryId === null).length;
}
