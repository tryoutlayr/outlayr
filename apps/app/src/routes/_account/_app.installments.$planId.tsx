import { createFileRoute } from "@tanstack/react-router";

import { InstallmentDetail } from "@/components/dashboard/installments/installment-detail";
import { InstallmentDetailSkeleton, InstallmentsLoadError } from "@/components/dashboard/installments/skeleton";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/installments/$planId")({
    component: Detail,
    errorComponent: InstallmentsError,
    head: pageHead("installment"),
    pendingComponent: InstallmentDetailSkeleton,
    pendingMinMs: 0,
    pendingMs: 0,
});

function Detail() {
    const { planId } = Route.useParams();
    return <InstallmentDetail planId={planId} />;
}

function InstallmentsError() {
    return <InstallmentsLoadError />;
}
