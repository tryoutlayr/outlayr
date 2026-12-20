import { createFileRoute, Outlet } from "@tanstack/react-router";

import { InstallmentFlowsProvider } from "@/components/dashboard/installments/installment-flows";

export const Route = createFileRoute("/_account/_app/installments")({
    component: InstallmentsLayout,
});

function InstallmentsLayout() {
    return (
        <InstallmentFlowsProvider>
            <Outlet />
        </InstallmentFlowsProvider>
    );
}
