import { useIntlayer } from "react-intlayer";

import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";

function SkeletonActions() {
    const { newPurchase, ui } = useIntlayer("dashboard-installments");
    return (
        <>
            <span className="bg-app-input border-app-rule text-app-label rounded-app-sm hidden h-8 items-center border px-3 font-medium @min-[40rem]:inline-flex">
                {ui.importScreenshot}
            </span>
            <span className="bg-primary text-primary-foreground text-app-label rounded-app-sm inline-flex h-8 items-center px-3 font-medium">
                {newPurchase}
            </span>
        </>
    );
}

export function InstallmentsLoadError({ onRetry }: { onRetry?: () => void } = {}) {
    const { title, ui } = useIntlayer("dashboard-installments");
    const retry =
        onRetry ??
        (() => {
            window.location.reload();
        });
    return (
        <main className="@container min-h-(--app-page) min-w-0 px-4 pb-5 sm:px-6 sm:pb-6" data-route-error>
            <div className="border-b">
                <PageBar title={title}>
                    <SkeletonActions />
                </PageBar>
            </div>
            <div className="border-app-rule flex flex-wrap items-center justify-between gap-3 border-b py-5">
                <p className="text-app-body font-medium">{ui.loadError}</p>
                <Button onClick={retry} type="button" variant="outline">
                    {ui.retry}
                </Button>
            </div>
        </main>
    );
}
