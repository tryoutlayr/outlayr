import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { inScope } from "@/lib/dashboard-series-ledger";
import { periodKeyIn, periodOf } from "@/lib/dashboard-series-period";
import { viewTransition } from "@/lib/motion";
import { useViewport } from "@/lib/viewport";

import { useInsightsFormat } from "../format";
import { calendarOf } from "./days";
import { useDaybookFormat } from "./format";

const dayNumber = (day: string) => String(Number(day.slice(8)));

const blanks = (count: number, prefix: string) =>
    Array.from({ length: count }, (_, index) => (
        <div className="border-app-rule h-[86px] border-t border-r max-md:h-[60px]" key={`${prefix}-${index}`} />
    ));

export function EmptyOverview({ mode }: { mode: "first" | "period" }) {
    const { filters, ledger, setFilters } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview").empty;
    const fmt = useInsightsFormat(ledger);
    const dayFmt = useDaybookFormat();
    const phone = useViewport({ below: 48 });
    const { accounts, span } = filters;
    const scope = { accounts };
    const book = calendarOf(ledger, span, scope);

    let title: string;
    let body: string;
    let action: ReactNode;
    if (mode === "first") {
        title = copy.firstRunTitle.value;
        body = copy.firstRunBody.value;
        action = (
            <Button
                nativeButton={false}
                render={<Link to="/import" viewTransition={viewTransition("push-left")} />}
                size="sm"
                type="button"
                variant="outline"
            >
                {copy.firstRunAction}
            </Button>
        );
    } else {
        const scoped = ledger.rows.filter(inScope(scope));
        const latestDay = scoped.reduce<string | null>(
            (latest, row) => (row.day <= ledger.today && (latest === null || row.day > latest) ? row.day : latest),
            null
        );
        const latestKey = latestDay === null ? null : periodKeyIn(book.kind, latestDay, ledger);
        const latestPeriod = latestKey === null ? null : periodOf(latestKey, ledger.firstDayOfMonth);
        title = copy.periodTitle({ period: fmt.spanShort(span) }).value;
        if (latestKey !== null && latestPeriod !== null && latestKey !== span.key) {
            body = copy.periodBody({ period: fmt.spanShort(latestPeriod) }).value;
            action = (
                <Button onClick={() => setFilters({ period: latestKey })} size="sm" type="button" variant="outline">
                    {copy.periodBack({ period: fmt.spanShort(latestPeriod) }).value}
                </Button>
            );
        } else {
            body = copy.firstRunBody.value;
            action = (
                <Button
                    nativeButton={false}
                    render={<Link to="/import" viewTransition={viewTransition("push-left")} />}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    {copy.firstRunAction}
                </Button>
            );
        }
    }

    const letters = dayFmt.weekLetters(ledger.firstWeekday, phone);
    const grid: ReactNode =
        book.kind === "year" ? (
            <div className="border-app-rule grid grid-cols-2 border-b border-l md:grid-cols-4">
                {book.months.map((month) => (
                    <div
                        className="border-app-rule text-muted-foreground min-h-[110px] border-t border-r p-4 md:min-h-[130px] md:p-5"
                        key={month.key}
                    >
                        <span className="text-app-title font-semibold">{dayFmt.monthShort(month.key)}</span>
                    </div>
                ))}
            </div>
        ) : (
            <div className="border-app-rule border-b border-l">
                <div className="grid grid-cols-7">
                    {letters.map((letter, index) => (
                        <div
                            className="text-muted-foreground text-app-caption py-1.5 text-center"
                            key={`${letter}-${index}`}
                        >
                            {letter}
                        </div>
                    ))}
                    {blanks(book.leading, "lead")}
                    {book.days.map((day) => (
                        <div
                            className="border-app-rule relative h-[86px] border-t border-r p-0 max-md:h-[60px]"
                            key={day.day}
                        >
                            <span className="text-muted-foreground text-app-caption absolute top-1.5 left-2 font-mono tabular-nums">
                                {dayNumber(day.day)}
                            </span>
                        </div>
                    ))}
                    {blanks(book.trailing, "trail")}
                </div>
            </div>
        );

    return (
        <div className="relative mt-8">
            <div aria-hidden className="opacity-60">
                {grid}
            </div>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[linear-gradient(transparent,var(--color-app-bg)_25%,var(--color-app-bg)_75%,transparent)] px-4 text-center">
                <h2 className="text-app-display text-app-ink font-semibold text-balance">{title}</h2>
                <p className="text-app-body text-muted-foreground max-w-96 text-balance">{body}</p>
                <div className="mt-2">{action}</div>
            </div>
        </div>
    );
}
