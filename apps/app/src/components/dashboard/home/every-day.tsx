import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { DayGrid } from "panelui-web/day-grid";
import { useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { GlassLens } from "@/components/ui/glass";
import { useChartMotion } from "@/lib/chart-motion";
import { lastMonthIn } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { repaintGlass } from "@/lib/glass/load";
import { money as moneyIn } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { categoryTone, useCategoryName, useDateFormat, useWeekLetters, useWholeMoney } from "./format";
import { dayEntries, everyDay, everyMonth, monthsOf, everyDayKind } from "./model";
import { clamp } from "./pace-geometry";
import { useTracker } from "./pace-tracker";

const WEEK = 7;
const PERCENT = 100;
const CARD_ENTRIES = 3;
// The parts size and tint their dots by level with no per-level hook, so these key off the level's own class.
const DOTS = [
    "[&_[class*='pu-size:0.2']]:[--pu-size:0.16] [&_[class*='pu-size:0.2']]:bg-app-strong",
    "[&_[class*='pu-size:0.42']]:[--pu-size:0.36] [&_[class*='pu-size:0.42']]:bg-[color-mix(in_oklab,var(--pu-color)_45%,var(--color-app-fill))]",
    "[&_[class*='pu-size:0.6']]:[--pu-size:0.56] [&_[class*='pu-size:0.6']]:bg-[color-mix(in_oklab,var(--pu-color)_62%,var(--color-app-fill))]",
    "[&_[class*='pu-size:0.8']]:[--pu-size:0.78] [&_[class*='pu-size:0.8']]:bg-[color-mix(in_oklab,var(--pu-color)_80%,var(--color-app-fill))]",
].join(" ");
const LEGEND = [
    "text-app-label gap-1.5 [&>:first-child]:mr-0.5 [&>:last-child]:ml-0.5 [&_span_span]:size-3.5 [&_span_span]:shrink-0",
    "[&>:nth-child(2)]:w-[2.24px] [&>:nth-child(3)]:w-[5.04px] [&>:nth-child(4)]:w-[7.84px] [&>:nth-child(5)]:w-[10.92px] [&>:nth-child(6)]:w-3.5",
].join(" ");
// The card below replaces the part's one-line tag.
const NO_TAG = "[&>span.absolute]:hidden";

function useMonthName(width: "narrow" | "short") {
    const { locale } = useLocale();
    const format = new Intl.DateTimeFormat(LANGUAGES[locale].date, {
        month: width,
        timeZone: "UTC",
    });
    return (key: string) => format.format(wallNoon(`${key.slice(0, 7)}-15`)).replace(".", "");
}

function Stat({ amount, day, label }: { amount: string; day?: string; label: string }) {
    return (
        <div className="wrap-anywhere not-first:mt-4">
            <div className="text-muted-foreground text-app-label">{label}</div>
            <div className="dash-figure text-app-title font-medium">{amount}</div>
            {day ? <div className="dash-figure text-muted-foreground text-app-caption">{day}</div> : null}
        </div>
    );
}

const MARKER_SIZE = 28;

interface Pointed {
    index: number;
    active: boolean;
}

function DayCard({ amount, day }: { amount: number; day: string }) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-home").everyDay;
    const date = useDateFormat();
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const entries = dayEntries(ledger, day, { accounts: filters.accounts }, filters.categories);
    return (
        <div
            aria-hidden
            className="bg-app-float text-app-ink border-app-edge rounded-app-lg border p-3 wrap-anywhere shadow-(--shadow-app-popover)"
        >
            <div className="text-app-caption text-muted-foreground flex justify-between gap-2">
                <span className="dash-figure">{date.weekday(day)}</span>
                <span>{entries.length === 1 ? copy.oneEntry : copy.manyEntries({ count: entries.length })}</span>
            </div>
            <div className="dash-figure text-app-title mt-1 font-semibold">{money(amount, ledger.currency)}</div>
            {entries.slice(0, CARD_ENTRIES).map((entry) => {
                const category = ledger.categories.get(entry.topId);
                return (
                    <div
                        className="text-app-label mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                        key={entry.key}
                    >
                        <span>
                            <u
                                className="me-2 inline-block size-1.5 rounded-full align-middle"
                                style={{ backgroundColor: category?.color ?? "var(--color-app-strong)" }}
                            />
                            {entry.note || (category ? categoryName(category) : "")}
                        </span>
                        <span className="dash-figure ms-auto">{money(entry.shown.amount, entry.shown.currency)}</span>
                    </div>
                );
            })}
        </div>
    );
}

function Days({ days }: { days: ReturnType<typeof everyDay> }) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-home").everyDay;
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const letters = useWeekLetters(ledger.firstWeekday);
    const monthName = useMonthName("short");
    const box = useRef<HTMLDivElement>(null);
    const [pointed, setPointed] = useState<Pointed | null>(null);
    const animated = useChartMotion().animationDuration !== 0;
    const highlight = useRef<HTMLSpanElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const size = useRef(MARKER_SIZE);
    const motion = useTracker(animated, ({ reveal, x, y }) => {
        const grid = box.current;
        const lens = highlight.current;
        const tip = card.current;
        if (!grid || !lens || !tip) {
            return;
        }
        lens.style.display = reveal ? "block" : "none";
        lens.style.transform = `translate(${x - MARKER_SIZE / 2}px, ${y - MARKER_SIZE / 2}px) scale(${(reveal * size.current) / MARKER_SIZE})`;
        repaintGlass(lens);
        const left = clamp(x - tip.offsetWidth / 2, 0, grid.clientWidth - tip.offsetWidth);
        tip.style.visibility = reveal ? "visible" : "hidden";
        tip.style.opacity = String(reveal);
        tip.style.translate = `${Math.round(left)}px ${Math.round(y + size.current / 2)}px`;
    });
    const dismiss = () => {
        motion.hide(animated);
        setPointed((last) => (last?.active ? { ...last, active: false } : last));
    };
    useLayoutMirror([pointed, animated, days.lead, days.cells.length], () => {
        const button = pointed?.active ? box.current?.querySelectorAll("button")[pointed.index] : undefined;
        if (button) {
            size.current = button.offsetWidth;
            motion.show(
                { x: button.offsetLeft + button.offsetWidth / 2, y: button.offsetTop + button.offsetHeight / 2 },
                animated
            );
        }
    });
    const quarter = everyDayKind(filters.range) === "quarter";
    const tone = categoryTone(filters.category ? ledger.categories.get(filters.category)?.color : undefined);
    const point = (button: HTMLElement | null | undefined) => {
        const index = button
            ? [...(button.parentElement?.querySelectorAll(":scope > button") ?? [])].indexOf(button)
            : -1;
        if (!button || index < 0 || (days.cells[index]?.amount ?? 0) <= 0) {
            dismiss();
            return;
        }
        setPointed((last) => (last?.active && last.index === index ? last : { index, active: true }));
    };
    const pointedCell = pointed ? days.cells[pointed.index] : undefined;
    const weeks = Math.ceil((days.lead + days.cells.length) / WEEK);
    const monthStarts = quarter
        ? monthsOf(ledger, filters.range).map((month) => ({
              column: Math.floor((days.lead + days.cells.findIndex((cell) => cell.day === month.from)) / WEEK) + 1,
              key: month.key,
          }))
        : [];
    const columns: CSSProperties = { gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` };
    const cells = days.cells.map((cell, index) => ({
        label: `${date.day(cell.day)} · ${money(cell.amount, ledger.currency)}`,
        level: index < days.measured.length ? cell.level : 0,
    }));
    return (
        <div className="flex flex-col gap-1">
            {quarter ? (
                <div className="dash-figure text-muted-foreground text-app-micro grid gap-1" style={columns}>
                    {monthStarts.map((month) => (
                        <span className="whitespace-nowrap" key={month.key} style={{ gridColumnStart: month.column }}>
                            {monthName(month.key)}
                        </span>
                    ))}
                </div>
            ) : (
                <DayGrid.Weekdays
                    className="dash-figure text-app-micro grid-cols-7 grid-rows-none! gap-1 [&>span]:justify-center"
                    labels={letters}
                />
            )}
            <div className="relative isolate z-10" ref={box}>
                <GlassLens
                    animated={animated}
                    className="outline-app-tint hidden rounded-full! outline-2 outline-offset-2"
                    kind="selection"
                    width={MARKER_SIZE}
                    height={MARKER_SIZE}
                    ref={highlight}
                    x={0}
                    y={0}
                />
                <DayGrid
                    lens={false}
                    aria-label={copy.title.value}
                    cells={cells}
                    className={`${animated ? "app-days-in" : ""} touch-manipulation [&>button[aria-pressed=true]:not(:focus-visible)]:ring-0! [&>button[aria-pressed=true]:not(:focus-visible)]:ring-offset-0! ${DOTS} ${NO_TAG}`}
                    columns={quarter ? undefined : WEEK}
                    offset={days.lead}
                    onPointerLeave={dismiss}
                    onPointerMove={(event) => {
                        const { currentTarget, pointerType, target } = event;
                        // The grid itself is the gap between two days, and the marker crosses it.
                        if (pointerType !== "touch" && target instanceof Element && target !== currentTarget) {
                            point(target.closest("button"));
                        }
                    }}
                    onValueChange={(index) => point(box.current?.querySelectorAll("button")[index])}
                    rows={quarter ? WEEK : undefined}
                    style={tone}
                    value={pointed?.active ? pointed.index : null}
                />
                <div
                    className="pointer-events-none invisible absolute top-0 left-0 z-30 mt-1.5 w-56 max-w-full"
                    data-glass-skip=""
                    ref={card}
                >
                    {pointedCell ? <DayCard amount={pointedCell.amount} day={pointedCell.day} /> : null}
                </div>
            </div>
        </div>
    );
}

function PanelHead({ action, title }: { action?: ReactNode; title: ReactNode }) {
    return (
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 pe-10">
            <h2 className="text-app-title font-semibold">{title}</h2>
            {action ? (
                <span className="dash-figure text-muted-foreground text-app-label min-w-0 wrap-anywhere">{action}</span>
            ) : null}
        </div>
    );
}

function EveryMonth() {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-home").everyDay;
    const { money } = useDisplayFormat();
    const { whole } = useWholeMoney(ledger.currency);
    const letter = useMonthName("narrow");
    const short = useMonthName("short");
    const animated = useChartMotion().animationDuration !== 0;
    const months = everyMonth(ledger, filters.range, { accounts: filters.accounts }, filters.categories);
    const tallest = Math.max(...months.months.map((month) => month.amount), 1);
    const last = lastMonthIn(filters.range, ledger.firstDayOfMonth);
    const color = filters.category ? ledger.categories.get(filters.category)?.color : undefined;
    const bar: CSSProperties & { "--bar": string } = { "--bar": color ?? "var(--color-app-tint)" };
    return (
        <section className="flex min-w-0 flex-col">
            <PanelHead action={copy.aDay({ amount: money(months.average, ledger.currency) })} title={copy.monthTitle} />
            <div className="flex flex-1 flex-col py-4" style={bar}>
                {/* A percentage height needs a definite parent, which a minimum height is not. */}
                <div className="relative min-h-40 flex-1">
                    <div className="absolute inset-0 flex items-end gap-1.5">
                        {months.months.map((month) => (
                            <span
                                className={`rounded-app-xs block flex-1 ${animated ? "transition-[height] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)" : ""} ${month.key === last ? "bg-(--bar)" : "bg-[color-mix(in_oklab,var(--bar)_55%,var(--color-app-fill))]"} ${month.amount > 0 ? "" : "bg-app-strong! h-0.5"}`}
                                key={month.key}
                                style={
                                    month.amount > 0 ? { height: `${(month.amount / tallest) * PERCENT}%` } : undefined
                                }
                            >
                                <span className="sr-only">{`${short(month.key)} · ${whole(month.amount)}`}</span>
                            </span>
                        ))}
                    </div>
                </div>
                <div className="mt-2 flex gap-1.5">
                    {months.months.map((month) => (
                        <span
                            className="dash-figure text-muted-foreground text-app-micro flex-1 text-center"
                            key={month.key}
                        >
                            {letter(month.key)}
                        </span>
                    ))}
                </div>
            </div>
            <div className="text-app-caption flex flex-wrap items-baseline gap-x-4 gap-y-1">
                {months.highest ? (
                    <span className="flex items-baseline gap-1.5">
                        <span className="text-muted-foreground">{copy.highest}</span>
                        <span className="dash-figure font-medium">{whole(months.highest.amount)}</span>
                        <span className="dash-figure text-muted-foreground">{short(months.highest.key)}</span>
                    </span>
                ) : null}
                {months.lowest ? (
                    <span className="ms-auto flex items-baseline gap-1.5">
                        <span className="text-muted-foreground">{copy.lowest}</span>
                        <span className="dash-figure font-medium">{whole(months.lowest.amount)}</span>
                        <span className="dash-figure text-muted-foreground">{short(months.lowest.key)}</span>
                    </span>
                ) : null}
            </div>
        </section>
    );
}

export function EveryDayPanel() {
    const { filters } = useDashboard();
    return everyDayKind(filters.range) === "year" ? <EveryMonth /> : <DayBreakdown />;
}

function DayBreakdown() {
    const { filters, ledger } = useDashboard();
    const { everyDay: copy } = useIntlayer("dashboard-home");
    const categoryName = useCategoryName();
    const date = useDateFormat();
    const numberLocale = useNumberLocale();
    const { money } = useDisplayFormat();
    const days = everyDay(ledger, filters.range, { accounts: filters.accounts }, filters.categories);
    const trimmed = (amount: number) => moneyIn(amount, ledger.currency, "auto", amount % 1 !== 0, numberLocale);
    const nameOf = (id: string | null) => {
        const category = id ? ledger.categories.get(id) : undefined;
        return category ? categoryName(category) : "";
    };
    const aDay = copy.aDay({ amount: money(days.average, ledger.currency) });
    const picked = filters.categories.length > 0;
    let stats = (
        <>
            <div className="text-app-label font-medium">{copy.emptyTitle}</div>
            <div className="text-muted-foreground text-app-label">{copy.emptyLine}</div>
        </>
    );
    if (days.top) {
        stats = (
            <>
                <Stat
                    amount={trimmed(days.top.amount)}
                    day={date.day(days.top.day)}
                    label={picked ? copy.biggest.value : copy.topDay({ name: nameOf(days.top.topId) }).value}
                />
                {picked ? <Stat amount={String(days.entries)} label={copy.entries.value} /> : null}
                {!picked && days.runnerUp ? (
                    <Stat
                        amount={trimmed(days.runnerUp.amount)}
                        day={date.day(days.runnerUp.day)}
                        label={copy.biggestAfter.value}
                    />
                ) : null}
            </>
        );
    }
    const quarter = everyDayKind(filters.range) === "quarter";
    return (
        <section className="flex min-w-0 flex-col">
            <PanelHead action={aDay} title={copy.title} />
            <div className="flex flex-1 flex-wrap gap-4 pt-3 pb-2">
                <div className={`min-w-0 grow self-start ${quarter ? "max-w-72 basis-48" : "max-w-56 basis-36"}`}>
                    <Days days={days} />
                </div>
                <div className="min-w-0 flex-[1_1_9rem]">{stats}</div>
            </div>
            <DayGrid.Legend
                className={`${LEGEND} ${DOTS}`}
                less={copy.less}
                more={copy.more}
                style={categoryTone(filters.category ? ledger.categories.get(filters.category)?.color : undefined)}
            />
        </section>
    );
}
