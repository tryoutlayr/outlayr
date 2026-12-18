import { useLocation } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";
import { Skeleton } from "@/components/ui/skeleton";

import { BudgetDetailScreen } from "./budget-detail";
import { PlanMonthScreen } from "./plan-month";
import { PlanYearScreen } from "./plan-year";

const PLAN_MONTH = /^\/budgets\/plan\/(\d{4}-\d{2})/u;
const PLAN = /^\/budgets\/plan\/?$/u;
const DETAIL = /^\/budgets\/[^/]+/u;
const ROWS = 8;

function Block({ className }: { className: string }) {
    return <Skeleton aria-hidden className={className} />;
}

function MonthSkeleton() {
    const { loadingLabel } = useIntlayer("dashboard");
    const { title } = useIntlayer("dashboard-budgets");
    return (
        <main aria-busy aria-label={loadingLabel.value} className="@container min-h-dvh min-w-0 px-4 pb-6 sm:px-6">
            <div className="flex min-h-dvh min-w-0 flex-col">
                <div className="border-app-rule border-b">
                    <div className="flex min-h-16 flex-wrap items-center gap-2 py-3">
                        <h1 className="text-app-heading mr-auto truncate font-semibold">{title}</h1>
                        <div className="flex items-center gap-2">
                            <Block className="hidden h-4 w-20 @[44rem]:block" />
                            <Block className="rounded-app-sm hidden h-8 w-24 @[44rem]:block" />
                            <Block className="rounded-app-sm h-9 w-28" />
                        </div>
                    </div>
                </div>
                <div className="border-app-rule grid min-w-0 gap-5 border-b pb-5 @[54rem]:grid-cols-[minmax(0,36%)_minmax(0,1fr)] @[54rem]:items-center @[54rem]:gap-7">
                    <div className="flex flex-col gap-2 pt-4">
                        <Block className="h-4 w-28" />
                        <Block className="h-9 w-48 max-w-full" />
                        <Block className="h-3 w-36 max-w-full" />
                        <Block className="rounded-app-sm mt-2 h-7 w-32" />
                    </div>
                    <Block className="rounded-app-lg mt-4 h-44 w-full @[54rem]:mt-0" />
                </div>
                <div className="min-w-0">
                    {Array.from({ length: ROWS }, (_, index) => (
                        <div className="border-app-rule border-b py-3.5" key={index}>
                            <div className="hidden items-center gap-10 @[54rem]:flex">
                                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                    <Block className="h-3.5 w-40 max-w-full" />
                                    <Block className="h-3 w-20" />
                                </div>
                                <Block className="h-4 w-[28%]" />
                            </div>
                            <div className="flex flex-col gap-2 @[54rem]:hidden">
                                <div className="flex items-center justify-between gap-3">
                                    <Block className="h-3.5 w-36 max-w-[60%]" />
                                    <Block className="h-3 w-16" />
                                </div>
                                <div className="flex items-center justify-between gap-3">
                                    <Block className="h-3 w-28" />
                                    <Block className="h-3 w-20" />
                                </div>
                                <Block className="h-2 w-full rounded-full" />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </main>
    );
}

function Screen() {
    const sample = useSample();
    const path = useLocation({ select: (location) => location.pathname });
    const month = PLAN_MONTH.exec(path)?.[1];
    if (month) {
        return <PlanMonthScreen month={month} />;
    }
    if (PLAN.test(path)) {
        return <PlanYearScreen />;
    }
    const first = sample.ledger.books.budgets.find((row) => row.deletedAt === null && row.categoryId !== null);
    return DETAIL.test(path) && first?.categoryId ? (
        <BudgetDetailScreen categoryId={first.categoryId} />
    ) : (
        <MonthSkeleton />
    );
}

export function BudgetsPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const path = useLocation({ select: (location) => location.pathname });
    if (path === "/budgets" || path === "/budgets/") {
        return <MonthSkeleton />;
    }
    return (
        <Sampled label={loadingLabel.value} sample={sample}>
            <Screen />
        </Sampled>
    );
}
