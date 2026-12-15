import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { lazy, Suspense, useId } from "react";
import type { ComponentProps, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { EveryDayTrigger } from "./every-day-trigger";
import { useCategoryName, useDateFormat, usePaceNames } from "./format";
import { paceCallouts, spendingPace } from "./pace";
import type { PaceCallout, PacePoint } from "./pace";
import type { AnnotationCallout, EndAnnotation, PacePlot as Plot } from "./pace-plot";

const MAX_TICKS = 5;

// A failed chunk drops only the plot; the chunk-reload guard still reloads after a stale deploy.
const noPlot: (props: ComponentProps<typeof Plot>) => null = () => null;
const PacePlot = lazy(async () => ({
    default: await import("./pace-plot").then((module) => module.PacePlot).catch(() => noPlot),
}));

function tickIndexes(length: number) {
    if (length <= 0) {
        return [];
    }
    if (length === 1) {
        return [0];
    }
    const count = Math.min(MAX_TICKS, length);
    return [...new Set(Array.from({ length: count }, (_, index) => Math.round((index * (length - 1)) / (count - 1))))];
}

function calloutPoint(points: readonly PacePoint[], callout: PaceCallout) {
    const exact = points.find((point) => point.day === callout.day);
    if (exact) {
        return exact;
    }
    return points.find((point) => point.day >= callout.day) ?? points.at(-1);
}

export function PaceChart({ quiet }: { quiet: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { add } = useIntlayer("dashboard");
    const { empty } = useIntlayer("dashboard-ledger");
    const copy = useIntlayer("dashboard-home");
    const names = usePaceNames();
    const date = useDateFormat();
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const { open } = useAccountFlows();
    const summaryId = `pace-summary-${useId().replaceAll(":", "")}`;
    const points = spendingPace(ledger, filters.range, filters, filters.categories);
    const callouts = paceCallouts(ledger, filters.range, filters, filters.categories);
    const end = points.at(-1);
    const last = end;
    const lastDay = last?.day ?? filters.range.to;
    const compare = (end?.previous ?? 0) > 0;
    const noSpending = quiet || !end?.spent;
    const filtered = filters.accounts.length > 0 || filters.categories.length > 0;
    const current = periodOf(filters.currentKey, ledger.firstDayOfMonth);
    const month = date.month(current.key);
    const monthTitle = `${month.charAt(0).toLocaleUpperCase()}${month.slice(1)}`;

    let emptyTitle: ReactNode = copy.hero.emptyTitle;
    let emptyLine: ReactNode = copy.hero.emptyLine;
    let emptyAction: ReactNode = (
        <Button onClick={() => open({ kind: "entry" })} type="button" variant="outline">
            <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
            {add.entry}
        </Button>
    );
    if (filtered) {
        emptyTitle = empty.noResults;
        emptyLine = empty.noResultsLine;
        emptyAction = (
            <Button onClick={() => setFilters({ accounts: [], categories: [] })} type="button" variant="outline">
                {empty.clearAll}
            </Button>
        );
    } else if (quiet) {
        emptyTitle = copy.hero.quietTitle;
        emptyLine = copy.hero.quietLine;
        emptyAction =
            filters.range.key === filters.currentKey ? (
                <Button onClick={() => open({ kind: "entry" })} type="button" variant="outline">
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                    {add.entry}
                </Button>
            ) : (
                <Button onClick={() => setFilters({ period: null, range: null })} type="button" variant="outline">
                    {copy.transactions.backTo({ month: monthTitle })}
                </Button>
            );
    }

    if (noSpending) {
        return (
            <section className="min-w-0">
                <div className="flex items-center justify-between gap-3 @4xl:hidden">
                    <h2 className="text-app-compact font-semibold">{copy.pace.title}</h2>
                    <EveryDayTrigger />
                </div>
                <Empty className="py-10 @4xl:py-14">
                    <EmptyHeader>
                        <EmptyTitle className="text-app-body text-app-ink font-medium">{emptyTitle}</EmptyTitle>
                        <EmptyDescription className="text-app-label text-app-muted max-w-96">
                            {emptyLine}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="mt-0">{emptyAction}</EmptyContent>
                </Empty>
            </section>
        );
    }

    const lastValue = last?.spent ?? 0;
    const ticks = tickIndexes(points.length)
        .map((index) => points[index]?.day)
        .filter((day): day is string => day !== undefined);
    const config = {
        spent: { label: copy.kpi.spent.value, color: "var(--color-app-trace)" },
        previous: { label: copy.pace.previous.value, color: "var(--color-app-ghost)" },
    };
    const annotationCallouts: AnnotationCallout[] = callouts.flatMap((callout) => {
        const point = calloutPoint(points, callout);
        if (!point) {
            return [];
        }
        const category = ledger.categories.get(callout.topId);
        return [
            {
                amount: money(callout.amount, ledger.currency),
                day: callout.day,
                label: category ? categoryName(category) : "",
                point,
            },
        ];
    });
    const summary = last
        ? [
              `${names.current.long} ${date.full(last.day)} ${money(last.spent, ledger.currency)}`,
              `${names.previous.long} ${date.full(last.priorDay)} ${money(last.previous, ledger.currency)}`,
              ...annotationCallouts.map((callout) => `${callout.label} ${date.full(callout.day)} ${callout.amount}`),
          ].join(". ")
        : "";
    const currentEnd: EndAnnotation | null = last
        ? { amount: money(last.spent, ledger.currency), name: names.current.short, value: last.spent }
        : null;
    const previousEnd: EndAnnotation | null =
        last && compare
            ? { amount: money(last.previous, ledger.currency), name: names.previous.short, value: last.previous }
            : null;
    const formatTick = (value: string, before: string | undefined) => {
        if (value === lastDay && lastDay === ledger.today) {
            return copy.pace.today({ day: date.dayNumber(ledger.today) }).value;
        }
        return before?.slice(0, 7) === value.slice(0, 7) ? date.dayNumber(value) : date.day(value);
    };

    return (
        <section className="min-w-0">
            <div className="flex items-center justify-between gap-3 @4xl:hidden">
                <h2 className="text-app-compact font-semibold">{copy.pace.title}</h2>
                <EveryDayTrigger />
            </div>
            <figure aria-describedby={summaryId} aria-label={copy.pace.title.value} className="m-0 min-w-0">
                <div className="app-home-chart-in mt-2 h-[230px] w-full @4xl:h-[260px]">
                    <Suspense fallback={null}>
                        <PacePlot
                            callouts={annotationCallouts}
                            compare={compare}
                            config={config}
                            current={currentEnd}
                            formatAmount={(value) => money(value, ledger.currency)}
                            formatDay={date.full}
                            formatTick={formatTick}
                            lastDay={lastDay}
                            lastValue={lastValue}
                            points={points}
                            previous={previousEnd}
                            ticks={ticks}
                        />
                    </Suspense>
                </div>
                <figcaption className="sr-only" id={summaryId}>
                    {summary}
                </figcaption>
            </figure>
        </section>
    );
}
