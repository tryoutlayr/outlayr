import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { GoalDetail } from "./goal-detail";

export function GoalDetailSkeleton() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const goal = sample.ledger.books.savingsGoals.find((row) => row.deletedAt === null);
    return (
        <Sampled label={loadingLabel.value} sample={sample}>
            <GoalDetail goalId={goal?.localId ?? ""} />
        </Sampled>
    );
}
