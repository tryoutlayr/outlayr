import { useContext } from "react";
import { useIntlayer } from "react-intlayer";

import { Skeleton } from "@/components/ui/skeleton";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

const TRANSACTION_ROWS = ["w-24", "w-16", "w-28", "w-20", "w-16", "w-24"] as const;
const CATEGORY_BARS = ["w-24", "w-20", "w-16", "w-24"] as const;
const UPCOMING_ROWS = ["w-20", "w-16", "w-24", "w-20"] as const;
const BUDGETS = ["w-16", "w-24", "w-20"] as const;

function Block({ className }: { className: string }) {
    // The same ink Skullet paints, so Home loads in the same grey as every other screen.
    return <Skeleton aria-hidden className={cn("bg-(--skullet-base)", className)} />;
}

function TransactionRow({ width }: { width: string }) {
    return (
        <div className="grid min-h-9 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-1.5 @4xl:grid-cols-[minmax(0,1fr)_8.75rem_6.875rem_6.25rem] @4xl:items-start @4xl:gap-x-4">
            <div className="flex min-w-0 items-center gap-2 @4xl:items-start">
                <Block className="size-6 shrink-0 rounded-md" />
                <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <Block className={`h-[18px] ${width}`} />
                    </div>
                    <div className="flex min-h-4 min-w-0 items-center gap-x-1.5 @4xl:hidden">
                        <Block className="h-3 w-20" />
                        <Block className="h-3 w-24" />
                    </div>
                </div>
            </div>
            <div className="hidden min-w-0 items-center gap-2 @4xl:flex">
                <Block className="h-[18px] w-24" />
            </div>
            <div className="hidden min-w-0 @4xl:block">
                <Block className="h-[18px] w-20" />
            </div>
            <div className="flex min-w-0 flex-col items-end gap-0.5">
                <Block className="h-[18px] w-16" />
            </div>
        </div>
    );
}

function UpcomingRow({ width }: { width: string }) {
    return (
        <div className="flex min-h-9 items-center gap-2.5 py-1.5">
            <Block className="size-6 shrink-0 rounded-md" />
            <Block className={`h-[18px] ${width}`} />
            <Block className="ms-auto h-4 w-16" />
            <Block className="h-[18px] w-14 shrink-0" />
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
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Block className="hidden h-6 w-44 @4xl:block" />
                    <div className="flex w-full min-w-0 items-center justify-between gap-3 @4xl:ms-auto @4xl:w-auto">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 @4xl:flex-none">
                            <Block className="h-[18px] w-28" />
                            <Block className="size-1 rounded-full" />
                            <Block className="h-[18px] w-20" />
                            <Block className="size-1 rounded-full" />
                            <Block className="h-[18px] w-24" />
                        </div>
                        <Block className="rounded-app-sm @4xl:h-app-control h-9 w-9 @4xl:w-24" />
                    </div>
                </div>
            </div>
            <div className="flex min-w-0 flex-col gap-2.5">
                <div className="flex min-w-0 flex-col items-start gap-1 @4xl:flex-row @4xl:flex-wrap @4xl:items-baseline @4xl:gap-x-3">
                    <Block className="h-14 w-52 max-w-full @4xl:h-[76px] @4xl:w-80" />
                    <Block className="h-6 w-64 max-w-full @4xl:h-7 @4xl:w-72" />
                </div>
                <div className="flex min-h-[18px] flex-wrap items-center gap-x-2 gap-y-1 @4xl:min-h-5">
                    <Block className="h-3.5 w-24" />
                    <Block className="h-3.5 w-20" />
                    <Block className="h-3.5 w-20" />
                </div>
            </div>
            <div className="min-w-0">
                <div className="flex items-center justify-between gap-3 @4xl:hidden">
                    <Block className="h-6 w-36" />
                    <Block className="h-[18px] w-20" />
                </div>
                <Block className="mt-2 h-[230px] w-full @4xl:h-[260px]" />
            </div>
            <section className="border-app-rule flex min-w-0 flex-col gap-3 border-t pt-5 @4xl:flex-row @4xl:flex-wrap @4xl:items-center @4xl:gap-x-5 @4xl:gap-y-2">
                <Block className="h-[18px] w-24" />
                <div className="grid grid-cols-2 gap-x-4 gap-y-4 @4xl:flex @4xl:flex-wrap @4xl:items-baseline @4xl:gap-x-5 @4xl:gap-y-2">
                    {Array.from({ length: incomeTracking ? 4 : 2 }, (_, index) => (
                        <div
                            className="grid grid-cols-[auto_auto] justify-start gap-x-1.5 @4xl:inline-flex @4xl:items-baseline"
                            key={index}
                        >
                            <Block className="h-[18px] w-14" />
                            <Block className="order-2 h-3.5 w-8 self-center @4xl:order-3" />
                            <Block className="order-3 col-span-2 h-[18px] w-20 @4xl:order-2 @4xl:col-span-1 @4xl:w-16" />
                        </div>
                    ))}
                </div>
                <div className="hidden @4xl:ms-auto @4xl:block">
                    <Block className="h-[18px] w-20" />
                </div>
            </section>
            <div className="border-app-rule grid min-w-0 grid-cols-1 items-start gap-x-10 gap-y-6 border-t pt-6 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <section className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                        <Block className="h-6 w-32" />
                        <div className="flex w-full min-w-0 items-center justify-between gap-4 @4xl:ms-auto @4xl:w-auto @4xl:justify-end">
                            <div className="flex items-center gap-4">
                                <span className="flex items-center py-1">
                                    <Block className="h-[18px] w-8" />
                                </span>
                                <span className="flex items-center py-1">
                                    <Block className="h-[18px] w-12" />
                                </span>
                                <span className="flex items-center py-1">
                                    <Block className="h-[18px] w-14" />
                                </span>
                            </div>
                            <span className="flex items-center">
                                <Block className="h-[18px] w-16" />
                            </span>
                        </div>
                    </div>
                    <div className="mt-3 flex flex-col">
                        <div className="grid grid-cols-1 gap-y-1 py-3 @4xl:grid-cols-[4.5rem_minmax(0,1fr)] @4xl:gap-x-4">
                            <div className="flex items-baseline justify-between gap-2 @4xl:flex-col @4xl:items-start @4xl:justify-start">
                                <Block className="h-[18px] w-14" />
                                <Block className="h-4 w-14" />
                            </div>
                            <div className="flex min-w-0 flex-col">
                                {TRANSACTION_ROWS.map((width, index) => (
                                    <TransactionRow key={index} width={width} />
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="border-app-rule mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
                        <Block className="h-4 w-20" />
                        <div className="ms-auto flex items-center gap-2">
                            <Block className="h-[18px] w-14" />
                            <Block className="rounded-app-xs size-7" />
                            <Block className="rounded-app-xs size-7" />
                        </div>
                    </div>
                </section>
                <div className="flex min-w-0 flex-col gap-5">
                    <section className="min-w-0">
                        <Block className="h-6 w-40" />
                        <div className="mt-4 flex flex-col gap-3.5">
                            {CATEGORY_BARS.map((width, index) => (
                                <div className="-mx-2 flex flex-col gap-2 px-2 py-1" key={index}>
                                    <div className="flex min-h-[18px] flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                        <Block className={`h-3.5 ${width}`} />
                                        <Block className="ms-auto h-3.5 w-16" />
                                        <Block className="h-3 w-9" />
                                    </div>
                                    <Block className="h-[3px] w-full rounded-full" />
                                </div>
                            ))}
                        </div>
                    </section>
                    <section className="border-app-rule min-w-0 border-t pt-5">
                        <div className="flex items-baseline justify-between gap-3">
                            <Block className="h-6 w-28" />
                            <Block className="h-[18px] w-16" />
                        </div>
                        <div className="mt-2 flex flex-col">
                            {UPCOMING_ROWS.map((width, index) => (
                                <UpcomingRow key={index} width={width} />
                            ))}
                        </div>
                    </section>
                </div>
            </div>
            <section className="border-app-rule min-w-0 border-t pt-6">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Block className="me-auto h-6 w-24" />
                    <Block className="h-[18px] w-24" />
                    <Block className="h-[18px] w-20" />
                </div>
                <div className="mt-4 grid gap-x-8 gap-y-5 @4xl:grid-cols-3">
                    {BUDGETS.map((width, index) => (
                        <div className="flex flex-col gap-2" key={index}>
                            <div className="flex min-h-[18px] flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <Block className={`h-3.5 ${width}`} />
                                <Block className="ms-auto h-3.5 w-20" />
                            </div>
                            <Block className="h-[3px] w-full rounded-full" />
                        </div>
                    ))}
                </div>
            </section>
        </main>
    );
}
