import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useChartMotion } from "@/lib/chart-motion";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { tickIndexes } from "../chart-ticks";
import { EveryDayTrigger } from "./every-day-trigger";
import { useCategoryName, useDateFormat, usePaceNames } from "./format";
import { paceCallouts, spendingPace } from "./pace";
import type { PaceCallout, PacePoint } from "./pace";
import type { AnnotationCallout } from "./pace-callouts";
import type { PaceReading } from "./pace-lens";
import { PacePlot } from "./pace-plot";
import type { EndAnnotation } from "./pace-plot";

const MAX_TICKS = 5;

function calloutPoint(points: readonly PacePoint[], callout: PaceCallout) {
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
    const animated = useChartMotion().animationDuration !== 0;
    // Hydration starts out static, so a chart the server already painted is never wiped in again.
    const [enters] = useState(animated);
    const { open } = useAccountFlows();
    const summaryId = `pace-summary-${useId().replaceAll(":", "")}`;
    const points = spendingPace(ledger, filters.range, filters, filters.categories);
    const callouts = paceCallouts(ledger, filters.range, filters, filters.categories);
    const last = points.at(-1);
    const lastDay = last?.day ?? filters.range.to;
    const compare = (last?.previous ?? 0) > 0;
    const noSpending = quiet || !last?.spent;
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
        if (filters.range.key !== filters.currentKey) {
            emptyAction = (
                <Button onClick={() => setFilters({ period: null, range: null })} type="button" variant="outline">
                    {copy.transactions.backTo({ month: monthTitle })}
                </Button>
            );
        }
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
    const ticks = tickIndexes(points.length, MAX_TICKS)
        .map((index) => points[index]?.day)
        .filter((day): day is string => day !== undefined);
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
    const read = ({ day, previous, priorDay, spent }: PacePoint): PaceReading => {
        const own = date.monthShort(day.slice(0, 7));
        const prior = date.monthShort(priorDay.slice(0, 7));
        // A month name is enough when both days share a number. A year apart, even the dates look the same.
        const sameDate = date.dayNumber(day) === date.dayNumber(priorDay);
        let labels = [date.day(day), date.day(priorDay)];
        if (own !== prior && sameDate) {
            labels = [own, prior];
        } else if (own === prior && sameDate) {
            labels = [copy.kpi.spent.value, copy.pace.previous.value];
        }
        const amounts = [money(spent, ledger.currency), money(previous, ledger.currency)];
        return {
            day: date.full(day),
            rows: labels.slice(0, compare ? 2 : 1).map((label, index) => ({ amount: amounts[index] ?? "", label })),
            spoken: `${date.full(day)} ${amounts[0]}${compare ? `. ${date.full(priorDay)} ${amounts[1]}` : ""}`,
        };
    };

    return (
        <section className="min-w-0">
            <div className="flex items-center justify-between gap-3 @4xl:hidden">
                <h2 className="text-app-compact font-semibold">{copy.pace.title}</h2>
                <EveryDayTrigger />
            </div>
            <figure aria-describedby={summaryId} aria-label={copy.pace.title.value} className="m-0 min-w-0">
                <div className={`mt-2 h-[230px] w-full @4xl:h-[260px] ${enters ? "app-home-chart-in" : ""}`}>
                    <PacePlot
                        animated={animated}
                        callouts={annotationCallouts}
                        compare={compare}
                        current={currentEnd}
                        formatTick={formatTick}
                        lastDay={lastDay}
                        lastValue={lastValue}
                        points={points}
                        previous={previousEnd}
                        read={read}
                        ticks={ticks}
                    />
                </div>
                <figcaption className="sr-only" id={summaryId}>
                    {summary}
                </figcaption>
            </figure>
        </section>
    );
}
