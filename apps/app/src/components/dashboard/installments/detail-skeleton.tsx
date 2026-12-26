import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { InstallmentDetail } from "./installment-detail";

export function InstallmentDetailSkeleton() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const plan = sample.ledger.books.installmentPlans.find((row) => row.deletedAt === null);
    return (
        <Sampled label={loadingLabel.value} sample={sample}>
            <InstallmentDetail planId={plan?.localId ?? ""} />
        </Sampled>
    );
}
