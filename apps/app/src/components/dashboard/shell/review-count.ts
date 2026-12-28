import { useQuery } from "@tanstack/react-query";
import { useMatch } from "@tanstack/react-router";
import { useContext } from "react";

import { moveQuestionsQuery } from "@/lib/account-state";
import { heldQuestions, reviewIdsOf } from "@/lib/dashboard-series-ledger";

import { DashboardContext } from "./dashboard";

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
