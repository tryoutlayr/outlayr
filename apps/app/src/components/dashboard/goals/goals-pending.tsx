import { useLocation } from "@tanstack/react-router";

import { GoalsListSkeleton } from "./goals-screen";
import { GoalDetailSkeleton } from "./skeleton";

export function GoalsPending() {
    const path = useLocation({ select: (location) => location.pathname });
    return /^\/goals\/[^/]+/u.test(path) ? <GoalDetailSkeleton /> : <GoalsListSkeleton />;
}
