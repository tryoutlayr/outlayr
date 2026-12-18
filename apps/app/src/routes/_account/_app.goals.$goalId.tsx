import { createFileRoute } from "@tanstack/react-router";

import { GoalDetail, GoalDetailSkeleton } from "@/components/dashboard/goals/goal-detail";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/goals/$goalId")({
    head: pageHead("goal"),
    component: Detail,
    pendingComponent: GoalDetailSkeleton,
    pendingMinMs: 0,
    pendingMs: 0,
});

function Detail() {
    const { goalId } = Route.useParams();
    return <GoalDetail goalId={goalId} />;
}
