import { useIntlayer } from "react-intlayer";

import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const ROWS = [0, 1, 2, 3, 4, 5];
const CELLS = [0, 1, 2, 3];
const ACTION_BAR = "bg-app-fill rounded-app-xs h-3.5";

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

export function InstallmentsListSkeleton() {
    const { title, comingUp, tabs, columns, status, ui } = useIntlayer("dashboard-installments");
    return (
        <main aria-busy className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="border-b">
                <PageBar title={title}>
                    <SkeletonActions />
                </PageBar>
            </div>
            <div className="border-app-rule grid grid-cols-2 gap-x-6 gap-y-4 border-b py-5 @min-[40rem]:flex @min-[40rem]:gap-0 @min-[40rem]:[&>*+*]:border-s @min-[40rem]:[&>*+*]:ps-6">
                {CELLS.map((cell) => (
                    <div className="flex min-w-0 flex-1 flex-col" key={cell}>
                        <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-20" />
                        <Skeleton className="bg-app-fill rounded-app-xs mt-2 h-7 w-40 max-w-full" />
                        <Skeleton className="bg-app-fill rounded-app-xs mt-1.5 h-3 w-24" />
                    </div>
                ))}
            </div>
            <div className="border-app-rule flex min-h-12 items-center justify-between gap-3 border-b">
                <div className="flex items-center gap-6">
                    <span className="text-app-label border-app-ink border-b-2 py-2.5 font-medium">{ui.plans}</span>
                    <span className="text-muted-foreground text-app-label py-2.5">{comingUp}</span>
                    <span className="text-muted-foreground text-app-label py-2.5">{tabs.paidOff}</span>
                </div>
                <span className="bg-app-input border-app-rule text-app-muted text-app-label rounded-app-sm inline-flex h-8 items-center border px-3">
                    {tabs.allAccounts}
                </span>
            </div>
            <div className="border-app-rule text-muted-foreground text-app-caption hidden h-9 items-center px-3 font-medium @min-[40rem]:grid @min-[40rem]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(5rem,auto)] @min-[40rem]:gap-x-4">
                <span>{ui.columns.purchase}</span>
                <span>{ui.columns.terms}</span>
                <span>{status.paid}</span>
                <span>{ui.columns.nextPayment}</span>
                <span className="text-end">{columns.leftToPay}</span>
            </div>
            <div className="@min-[40rem]:hidden">
                {ROWS.map((row) => (
                    <div className="border-app-rule space-y-2 border-b py-3" key={row}>
                        <div className="flex items-center justify-between gap-3">
                            <Skeleton className="bg-app-fill rounded-app-xs h-4 w-32" />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-16" />
                        </div>
                        <div className="flex items-center justify-between gap-3">
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-24" />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-24" />
                        </div>
                    </div>
                ))}
            </div>
            <div className="@max-[39.99rem]:hidden">
                {ROWS.map((row) => (
                    <div
                        className="border-app-rule grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(5rem,auto)] items-center gap-x-4 border-b py-4"
                        key={row}
                    >
                        <div className="space-y-2">
                            <Skeleton className={ACTION_BAR} />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-1/2" />
                        </div>
                        <div className="space-y-2">
                            <Skeleton className={ACTION_BAR} />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-1/2" />
                        </div>
                        <div className="space-y-2">
                            <Skeleton className={ACTION_BAR} />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-1/2" />
                        </div>
                        <div className="space-y-2">
                            <Skeleton className={ACTION_BAR} />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-1/2" />
                        </div>
                        <div className="flex flex-col items-end gap-2">
                            <Skeleton className={ACTION_BAR} />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3 w-16" />
                        </div>
                    </div>
                ))}
            </div>
        </main>
    );
}

export function InstallmentDetailSkeleton() {
    const { title } = useIntlayer("dashboard-installments");
    return (
        <main aria-busy className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6">
            <div className="border-b">
                <PageBar title={title} />
            </div>
            <div className="border-app-rule grid grid-cols-2 gap-4 border-b py-5 @min-[40rem]:grid-cols-4">
                {CELLS.map((cell) => (
                    <div className="min-w-0" key={cell}>
                        <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-20" />
                        <Skeleton className="bg-app-fill rounded-app-xs mt-2 h-7 w-32 max-w-full" />
                        <Skeleton className="bg-app-fill rounded-app-xs mt-1.5 h-3 w-20" />
                    </div>
                ))}
            </div>
            <div className="border-app-rule border-b py-5">
                <div className="flex items-center justify-between">
                    <Skeleton className="bg-app-fill rounded-app-xs h-4 w-32" />
                    <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-12" />
                </div>
                <Skeleton className="bg-app-fill mt-3 h-2 w-full rounded-[1px]" />
            </div>
            <div className="grid gap-8 pt-6 @min-[52rem]:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                <div>
                    {ROWS.slice(0, 5).map((row) => (
                        <div
                            className="border-app-rule flex items-center justify-between gap-4 border-b py-4"
                            key={row}
                        >
                            <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-24" />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-28" />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-20" />
                        </div>
                    ))}
                </div>
                <div>
                    {CELLS.map((row) => (
                        <div
                            className="border-app-rule flex items-center justify-between gap-4 border-b py-4"
                            key={row}
                        >
                            <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-20" />
                            <Skeleton className="bg-app-fill rounded-app-xs h-3.5 w-24" />
                        </div>
                    ))}
                </div>
            </div>
        </main>
    );
}

export function InstallmentsLoadError({ onRetry }: { onRetry?: () => void } = {}) {
    const { title, importScreenshot, newPurchase, ui } = useIntlayer("dashboard-installments");
    const retry =
        onRetry ??
        (() => {
            window.location.reload();
        });
    return (
        <main className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="border-b">
                <PageBar title={title}>
                    <span className="bg-app-input border-app-rule text-app-label rounded-app-sm hidden h-8 items-center border px-3 font-medium @min-[40rem]:inline-flex">
                        {importScreenshot}
                    </span>
                    <span className="bg-primary text-primary-foreground text-app-label rounded-app-sm inline-flex h-8 items-center px-3 font-medium">
                        {newPurchase}
                    </span>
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
