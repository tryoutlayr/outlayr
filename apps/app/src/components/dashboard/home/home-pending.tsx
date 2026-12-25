import { useContext } from "react";
import { useIntlayer } from "react-intlayer";

import { Skeleton } from "@/components/ui/skeleton";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

const TRANSACTION_ROWS = ["w-24", "w-16", "w-28", "w-20", "w-16", "w-24"] as const;
const CATEGORY_BARS = ["w-24", "w-20", "w-16", "w-24"] as const;
const UPCOMING_ROWS = ["w-20", "w-16", "w-24", "w-20"] as const;
const BUDGETS = ["w-16", "w-24", "w-20"] as const;

function Block({ className }: { className: string }) {
    return <Skeleton aria-hidden className={className} />;
}

function PendingRow({ width }: { width: string }) {
    return (
        <div className="flex h-10 items-center gap-2.5">
            <Block className="rounded-app-sm size-6" />
            <Block className={`h-3 ${width}`} />
            <Block className="ms-auto h-3 w-16" />
        </div>
    );
}

export function HomePending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const { incomeTracking } = useContext(LedgerSettingsContext);
    return (
        <main
            aria-busy
            aria-label={loadingLabel.value}
            className="@container flex min-w-0 flex-col gap-5 px-4 pt-4 pb-8 lg:px-6 lg:pt-[22px]"
        >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Block className="hidden h-6 w-44 @4xl:block" />
                <div className="flex w-full min-w-0 items-center justify-between gap-3 @4xl:ms-auto @4xl:w-auto">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 @4xl:flex-none">
                        <Block className="h-4 w-28" />
                        <Block className="size-1 rounded-full" />
                        <Block className="h-4 w-20" />
                        <Block className="size-1 rounded-full" />
                        <Block className="h-4 w-24" />
                    </div>
                    <Block className="rounded-app-sm @4xl:h-app-control h-9 w-9 @4xl:w-24" />
                </div>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
                <Block className="h-[52px] w-52 @4xl:h-[72px] @4xl:w-80" />
                <Block className="hidden h-5 w-64 @4xl:block" />
                <div className="flex flex-wrap gap-2">
                    <Block className="h-3 w-24" />
                    <Block className="h-3 w-24" />
                    <Block className="h-3 w-28" />
                </div>
            </div>
            <div className="flex min-w-0 flex-col gap-4">
                <div className="flex items-center justify-between gap-3 @4xl:hidden">
                    <Block className="h-5 w-36" />
                    <Block className="h-4 w-20" />
                </div>
                <Block className="h-[230px] w-full @4xl:h-[260px]" />
            </div>
            <div className="border-app-rule flex min-w-0 flex-col gap-4 border-t pt-5 @4xl:flex-row @4xl:items-center @4xl:gap-6">
                <Block className="h-4 w-24" />
                <div className="grid grid-cols-2 gap-x-4 gap-y-4 @4xl:flex @4xl:flex-wrap @4xl:items-center @4xl:gap-6">
                    {Array.from({ length: incomeTracking ? 4 : 2 }, (_, index) => (
                        <Block className="h-4 w-28" key={index} />
                    ))}
                </div>
                <Block className="hidden h-4 w-20 @4xl:ms-auto @4xl:block" />
            </div>
            <div className="border-app-rule grid min-w-0 grid-cols-1 items-start gap-x-10 gap-y-6 border-t pt-6 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                        <Block className="h-5 w-32" />
                        <div className="flex w-full items-center justify-between gap-4 @4xl:ms-auto @4xl:w-auto">
                            <div className="flex gap-4">
                                <Block className="h-4 w-8" />
                                <Block className="h-4 w-16" />
                                <Block className="h-4 w-12" />
                            </div>
                            <Block className="h-4 w-16" />
                        </div>
                    </div>
                    <div className="divide-app-rule mt-3 flex flex-col divide-y">
                        {TRANSACTION_ROWS.map((width, index) => (
                            <div className="py-2" key={index}>
                                <PendingRow width={width} />
                            </div>
                        ))}
                    </div>
                    <div className="border-app-rule mt-1 flex items-center gap-3 border-t pt-3">
                        <Block className="h-3 w-20" />
                        <Block className="ms-auto h-3 w-14" />
                        <Block className="rounded-app-sm size-6" />
                        <Block className="rounded-app-sm size-6" />
                    </div>
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                    <div className="min-w-0">
                        <Block className="h-5 w-40" />
                        <div className="mt-4 flex flex-col gap-3.5">
                            {CATEGORY_BARS.map((width, index) => (
                                <div className="flex flex-col gap-2" key={index}>
                                    <div className="flex justify-between gap-2">
                                        <Block className={`h-3 ${width}`} />
                                        <Block className="h-3 w-16" />
                                    </div>
                                    <Block className="h-[3px] w-full rounded-full" />
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="border-app-rule min-w-0 border-t pt-5">
                        <div className="flex items-center justify-between gap-3">
                            <Block className="h-5 w-28" />
                            <Block className="h-3 w-16" />
                        </div>
                        <div className="mt-2 flex flex-col">
                            {UPCOMING_ROWS.map((width, index) => (
                                <PendingRow key={index} width={width} />
                            ))}
                        </div>
                    </div>
                </div>
            </div>
            <div className="border-app-rule border-t pt-6">
                <div className="flex items-center gap-3">
                    <Block className="h-5 w-24" />
                    <Block className="ms-auto h-3 w-24" />
                    <Block className="h-4 w-20" />
                </div>
                <div className="mt-4 grid gap-x-8 gap-y-5 @4xl:grid-cols-3">
                    {BUDGETS.map((width) => (
                        <div className="flex flex-col gap-2" key={width}>
                            <div className="flex justify-between">
                                <Block className={`h-3 ${width}`} />
                                <Block className="h-3 w-20" />
                            </div>
                            <Block className="h-[3px] w-full rounded-full" />
                        </div>
                    ))}
                </div>
            </div>
        </main>
    );
}
