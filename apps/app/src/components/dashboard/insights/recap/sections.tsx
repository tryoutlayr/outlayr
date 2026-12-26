import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { periodKeyOf, periodOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import { useInsightsFormat } from "../format";
import type { Daybook } from "../overview/days";
import { useCategoryLabel } from "../overview/format";
import { FIGURE, stepStyle } from "../parts";
import { useCategoryColors } from "../shell/colors";
import { SectionHeader } from "../shell/parts";
import { DailyPlot } from "./daily-plot";
import type { DailyPoint } from "./daily-plot";
import type { Recap } from "./model";
import { dailyTicks, topDaysOf, topDaysShareOf } from "./summary";

const GHOST_BARS = [32, 52, 60, 44, 58, 70, 34] as const;
const GHOST_COUNT = 35;
const CHANGES_SHOWN = 3;

export function RecapStats({ book, incomeTracking, recap }: { book: Daybook; incomeTracking: boolean; recap: Recap }) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const copy = useIntlayer("dashboard-insights-recap").stats;
    const days = recap.days.length;
    const average = days === 0 ? 0 : recap.spent / days;
    const noSpend = recap.days.filter((day) => day.spent === 0).length;
    const items = incomeTracking
        ? [
              { id: "income", label: copy.income, value: fmt.whole(book.income) },
              { id: "spent", label: copy.spent, value: fmt.whole(recap.spent) },
              { id: "kept", label: copy.kept, value: fmt.whole(book.kept) },
          ]
        : [
              { id: "spent", label: copy.spent, value: fmt.whole(recap.spent) },
              { id: "average", label: copy.average, value: fmt.whole(average) },
              { id: "noSpend", label: copy.noSpendDays, value: String(noSpend) },
          ];
    return (
        <dl className="border-app-rule grid grid-cols-3 gap-x-4 border-y py-4">
            {items.map((item, index) => (
                <div className="min-w-0" data-recap="row" key={item.id} style={stepStyle(index)}>
                    <dt className="text-muted-foreground text-app-label leading-4 font-medium">{item.label}</dt>
                    <dd className="text-app-ink text-app-compact @3xl:text-app-figure mt-1.5 min-w-0 font-sans leading-tight font-medium whitespace-nowrap tabular-nums">
                        {item.value}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

function barLabelOf(day: { spent: number }, category: string, baseLabel: string, noSpend: string) {
    if (day.spent === 0) {
        return noSpend;
    }
    if (category === "") {
        return baseLabel;
    }
    return `${category} · ${baseLabel}`;
}

export function RecapDaily({
    action,
    book,
    onSelect,
    selectedDay,
}: {
    action: ReactNode;
    book: Daybook;
    onSelect: (day: string) => void;
    selectedDay: string | null;
}) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const copy = useIntlayer("dashboard-insights-recap");
    const categoryLabel = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const days = book.kind === "year" ? [] : book.days;
    const points: DailyPoint[] = days.map((day) => {
        const amount = fmt.whole(day.spent);
        const date = fmt.date(day.day);
        const category = categoryLabel(day.topCategoryId);
        const baseLabel = date === "" ? amount : copy.daily.barLabel({ amount, date }).value;
        return {
            color: categoryColor(day.topCategoryId),
            day: day.day,
            label: barLabelOf(day, category, baseLabel, copy.daily.barNoSpend({ date }).value),
            spent: day.spent,
        };
    });
    const ticks = dailyTicks(days, fmt.date).map(({ index, label }) => ({ key: String(index), label }));
    return (
        <section aria-label={copy.daily.title.value} className="mt-4 min-w-0">
            <SectionHeader action={action} title={copy.daily.title} />
            <div className="mt-1">
                <DailyPlot
                    ariaLabel={copy.daily.title.value}
                    onSelect={onSelect}
                    points={points}
                    selectedDay={selectedDay}
                    ticks={ticks}
                />
            </div>
        </section>
    );
}

export function RecapTopDays({
    book,
    onSelect,
    selectedDay,
}: {
    book: Daybook;
    onSelect: (day: string) => void;
    selectedDay: string | null;
}) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const copy = useIntlayer("dashboard-insights-recap");
    const categoryLabel = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const topDays = topDaysOf(book);
    if (topDays.length === 0) {
        return null;
    }
    const percent = fmt.share(topDaysShareOf(book, topDays));
    const title =
        topDays.length >= 2 ? copy.topDays.titleTwo({ percent }).value : copy.topDays.titleOne({ percent }).value;
    return (
        <section aria-label={title} className="min-w-0">
            <SectionHeader title={title} />
            <ul className="border-app-rule m-0 list-none border-t p-0">
                {topDays.map((cell, index) => {
                    const [entry] = cell.entries;
                    const categoryId = entry?.topId ?? cell.topCategoryId;
                    const category = categoryLabel(categoryId);
                    const name = entry?.note.trim() || category;
                    const meta = [fmt.date(cell.day), category].filter((part) => part !== "").join(" · ");
                    const selected = selectedDay === cell.day;
                    return (
                        <li className="border-app-rule border-b last:border-b-0" key={cell.day}>
                            <button
                                aria-pressed={selected}
                                className={cn(
                                    "focus-visible:outline-app-tint hover:bg-app-hover flex min-h-14 w-full items-center gap-2.5 px-1 py-2.5 text-left transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2",
                                    selected && "bg-app-group"
                                )}
                                data-inspected={selected ? "true" : undefined}
                                data-recap="row"
                                onClick={() => onSelect(cell.day)}
                                style={stepStyle(index)}
                                type="button"
                            >
                                <span
                                    aria-hidden
                                    className="inline-block size-[9px] shrink-0 rounded-full"
                                    style={{ background: categoryColor(categoryId) }}
                                />
                                <span className="min-w-0 flex-1">
                                    <span className="text-app-body text-app-ink block truncate font-semibold">
                                        {name}
                                    </span>
                                    <span className="text-muted-foreground text-app-label block truncate">{meta}</span>
                                </span>
                                <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                                    {fmt.whole(cell.spent)}
                                </span>
                                <span aria-hidden className="text-muted-foreground shrink-0">
                                    ›
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

export function RecapChanges({
    onSelect,
    priorName,
    recap,
    selectedCategory,
}: {
    onSelect: (categoryId: string) => void;
    priorName: string;
    recap: Recap;
    selectedCategory: string | null;
}) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const copy = useIntlayer("dashboard-insights-recap");
    const categoryLabel = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const rows = recap.mostChange.filter((row) => row.delta !== 0).slice(0, CHANGES_SHOWN);
    if (recap.priorSpent <= 0 || rows.length === 0) {
        return null;
    }
    return (
        <section aria-label={copy.changes.title.value} className="min-w-0">
            <SectionHeader
                action={
                    <span className="text-muted-foreground text-app-label">
                        {copy.changes.vs({ month: priorName }).value}
                    </span>
                }
                title={copy.changes.title}
            />
            <ul className="border-app-rule m-0 list-none border-t p-0">
                {rows.map((row, index) => {
                    const name = categoryLabel(row.id) || row.name;
                    const selected = selectedCategory === row.id;
                    return (
                        <li className="border-app-rule border-b last:border-b-0" key={row.id}>
                            <button
                                aria-pressed={selected}
                                className={cn(
                                    "focus-visible:outline-app-tint hover:bg-app-hover flex min-h-14 w-full items-center gap-2.5 px-1 py-2.5 text-left transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2",
                                    selected && "bg-app-group"
                                )}
                                data-inspected={selected ? "true" : undefined}
                                data-recap="row"
                                onClick={() => onSelect(row.id)}
                                style={stepStyle(index)}
                                type="button"
                            >
                                <span
                                    aria-hidden
                                    className="inline-block size-[9px] shrink-0 rounded-full"
                                    style={{ background: categoryColor(row.id) }}
                                />
                                <span className="text-app-body text-app-ink min-w-0 flex-1 truncate font-medium">
                                    {name}
                                </span>
                                <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                                    {fmt.signedWhole(row.delta)}
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** An empty month keeps the period stepper usable and points back to the latest recap. */
export function EmptyMonth({
    hasCurrentEntries,
    latest,
    month,
}: {
    hasCurrentEntries: boolean;
    latest: { key: string; name: string } | null;
    month: Period;
}) {
    const { ledger, setFilters } = useDashboard();
    const { open } = useAccountFlows();
    const fmt = useInsightsFormat(ledger);
    const copy = useIntlayer("dashboard-insights-recap").empty;
    const overview = useIntlayer("dashboard-insights-overview").empty;
    const monthName = fmt.spanShort(month);
    let body: string = copy.firstBody.value;
    let action = (
        <Button onClick={() => open({ kind: "entry" })} size="sm" type="button" variant="outline">
            <Glyph icon={Add01Icon} size={16} />
            {copy.add}
        </Button>
    );
    if (latest !== null) {
        body = copy.latest({ month: latest.name }).value;
        action = (
            <Button onClick={() => setFilters({ period: latest.key })} size="sm" type="button" variant="outline">
                {copy.back({ month: latest.name })}
            </Button>
        );
    } else if (hasCurrentEntries) {
        const period = periodKeyOf(ledger.today, ledger.firstDayOfMonth);
        const current = fmt.spanShort(periodOf(period, ledger.firstDayOfMonth));
        body = overview.periodBody({ period: current }).value;
        action = (
            <Button
                nativeButton={false}
                render={<Link to="/insights" search={(prev) => ({ accounts: prev.accounts, period })} />}
                size="sm"
                variant="outline"
            >
                {overview.periodBack({ period: current })}
            </Button>
        );
    }
    return (
        <div className="relative mt-8 min-w-0 @[900px]:mt-14">
            <div
                aria-hidden
                className="border-app-rule flex h-[240px] items-end gap-[2px] border-b @[900px]:h-[390px] @[900px]:gap-2"
            >
                {Array.from({ length: GHOST_COUNT }, (_, index) => (
                    <span
                        className="border-app-rule flex-1 border opacity-60"
                        key={index}
                        style={{ height: `${GHOST_BARS[index % GHOST_BARS.length] ?? 32}%` }}
                    />
                ))}
            </div>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[linear-gradient(90deg,transparent,var(--color-app-bg)_26%,var(--color-app-bg)_74%,transparent)] px-4 text-center">
                <h2 className="text-app-display text-app-ink font-semibold text-balance">
                    {copy.title({ month: monthName }).value}
                </h2>
                <p className="text-app-body text-muted-foreground max-w-96 text-balance">{body}</p>
                <div className="mt-2">{action}</div>
            </div>
        </div>
    );
}
