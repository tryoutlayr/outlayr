import ArrowRight02Icon from "@hugeicons/core-free-icons/ArrowRight02Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import ChartLineData01Icon from "@hugeicons/core-free-icons/ChartLineData01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { useToast } from "panelui-web/toast";
import type { ReactNode } from "react";
import { useState, useTransition } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { searchPatch } from "@/components/dashboard/shell/filters";
import { IconButton } from "@/components/ui/icon-button";
import { warmChunk } from "@/lib/chunk-reload";
import { NEUTRAL_COLOR } from "@/lib/dashboard-series-ledger";
import { isPeriodKey, priorSlice } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { PANEL, COMPACT } from "./card-frame";
import { Empty } from "./empty";
import { titled, useCategoryName, useDateFormat } from "./format";
import { everyDayKind, spendSplit } from "./model";
import type { SetupState, SpendSlice } from "./model";
import { spendingPace } from "./pace";
import { PaceChart } from "./pace-chart";

type CalendarModule = typeof import("./every-day");
let calendarRequest: Promise<CalendarModule> | undefined;

function prepareCalendar() {
    if (!calendarRequest) {
        // A failed optional view must not reload the dashboard underneath the visitor.
        const request = import("./every-day").catch((error: Error) => {
            calendarRequest = undefined;
            throw error;
        });
        calendarRequest = request;
        warmChunk(() => request);
    }
    return calendarRequest;
}

function warmCalendar() {
    void prepareCalendar();
}

const CHART_PANEL = `${PANEL} ${COMPACT} flex min-h-[306px] flex-col p-5 @max-[40rem]:min-h-0 @max-[40rem]:p-0`;
const HEADING = "text-app-title min-h-6 font-semibold tracking-tight";
const ROW = "hover:bg-app-hover -mx-2 flex text-start flex-col gap-2 rounded-app-sm px-2 py-1";

interface LegendName {
    long: string;
    short: string;
}

function usePaceLegend() {
    const { filters, ledger } = useDashboard();
    const { locale } = useLocale();
    const date = useDateFormat();
    const { rangeLabel } = useIntlayer("dashboard").filters;
    const prior = priorSlice(filters.range, ledger.today, ledger.firstDayOfMonth);
    const calendar = isPeriodKey(filters.range.key) && ledger.firstDayOfMonth === 1;
    const name = (period: Period): LegendName => {
        if (calendar) {
            return {
                long: titled(date.month(period.key), locale),
                short: titled(date.monthShort(period.key), locale),
            };
        }
        // Year-to-date and its comparison can have identical month and day labels.
        const format = filters.range.to.slice(0, 4) === prior.from.slice(0, 4) ? date.day : date.full;
        const from = format(period.from);
        const label = period.from === period.to ? from : rangeLabel({ from, to: format(period.to) }).value;
        return { long: label, short: label };
    };
    return {
        current: name({ ...filters.range, to: ledger.today < filters.range.to ? ledger.today : filters.range.to }),
        previous: name(prior),
    };
}

function LegendItem({ name, tone }: { name: LegendName; tone: "trace" | "ghost" }) {
    return (
        <span className="flex items-center gap-1.5">
            <span
                aria-hidden
                className={
                    tone === "trace"
                        ? "h-0.5 w-4 rounded-full bg-(--color-app-trace)"
                        : "border-app-ghost w-4 border-t-2 border-dashed"
                }
            />
            <span className="text-muted-foreground text-app-caption">
                <span className="@max-xl:hidden">{name.long}</span>
                <span className="hidden @max-xl:inline">{name.short}</span>
            </span>
        </span>
    );
}

function PacePanel({ quiet }: { quiet: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const copy = useIntlayer("dashboard-home");
    const { empty } = useIntlayer("dashboard-ledger");
    const { crash } = useIntlayer("dashboard-shell");
    const toast = useToast();
    const [panel, setPanel] = useState<CalendarModule | null>(null);
    const [pending, startTransition] = useTransition();
    const legend = usePaceLegend();
    const points = spendingPace(ledger, filters.range, filters, filters.categories);
    const end = points.at(-1);
    const compare = (end?.previous ?? 0) > 0;
    const noSpending = quiet || !end?.spent;
    const filtered = filters.accounts.length > 0 || filters.categories.length > 0;
    const placeholder = quiet
        ? { title: copy.hero.quietTitle, body: copy.hero.quietLine }
        : { title: copy.hero.emptyTitle, body: copy.hero.emptyLine };
    const daysLabel = everyDayKind(filters.range) === "year" ? copy.everyDay.monthTitle : copy.everyDay.title;
    const calendar = noSpending ? null : panel;
    const toggle = () => {
        if (calendar) {
            setPanel(null);
            return;
        }
        startTransition(async () => {
            try {
                setPanel(await prepareCalendar());
            } catch {
                toast.add({
                    actionProps: { children: crash.reload.value, onClick: () => window.location.reload() },
                    title: crash.title.value,
                    type: "destructive",
                });
            }
        });
    };
    return (
        <section className={`${CHART_PANEL} @container/pace`}>
            <div
                className={
                    calendar ? "relative flex h-0 justify-end" : "flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1"
                }
            >
                {calendar ? null : <h2 className={HEADING}>{copy.pace.title}</h2>}
                {!calendar && !noSpending && compare ? (
                    <div className="ms-auto flex flex-wrap items-center gap-x-3 gap-y-1 @max-sm/pace:order-last @max-sm/pace:w-full">
                        <LegendItem name={legend.current} tone="trace" />
                        <LegendItem name={legend.previous} tone="ghost" />
                    </div>
                ) : null}
                {noSpending ? null : (
                    <IconButton
                        aria-busy={pending}
                        className={`${calendar || !compare ? "ms-auto" : "@max-sm/pace:ms-auto"} aria-busy:bg-app-hover`}
                        icon={calendar ? ChartLineData01Icon : Calendar03Icon}
                        label={(calendar ? copy.pace.title : daysLabel).value}
                        onClick={pending ? undefined : toggle}
                        onFocus={warmCalendar}
                        onPointerDown={warmCalendar}
                        onPointerEnter={warmCalendar}
                        size="sm"
                    />
                )}
            </div>
            {noSpending ? (
                <Empty
                    action={
                        filtered ? (
                            <Button variant="outline" onClick={() => setFilters({ accounts: [], categories: [] })}>
                                {empty.clearAll}
                            </Button>
                        ) : null
                    }
                    body={filtered ? empty.noResultsLine : placeholder.body}
                    flush
                    kind="panel"
                    title={filtered ? empty.noResults : placeholder.title}
                />
            ) : null}
            {calendar ? <calendar.EveryDayPanel /> : null}
            {!calendar && !noSpending ? <PaceChart compare={compare} points={points} /> : null}
        </section>
    );
}

function RowBody({
    amount,
    color,
    name,
    percent,
    share,
}: {
    amount: string;
    color: string;
    name: ReactNode;
    percent: string;
    share: number;
}) {
    return (
        <>
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 wrap-anywhere">
                <span className="text-app-label font-medium">{name}</span>
                <span className="dash-figure ms-auto flex flex-wrap items-baseline justify-end gap-x-2 text-end">
                    <span className="text-app-label">{amount}</span>
                    <span className="text-muted-foreground text-app-caption min-w-9">{percent}</span>
                </span>
            </span>
            <span aria-hidden className="bg-app-fill rounded-app-xs block h-[9px] overflow-hidden @max-xl:h-2">
                <span
                    className="app-bar-grow-in rounded-app-xs block h-full"
                    style={{ backgroundColor: color, width: `${share * 100}%` }}
                />
            </span>
        </>
    );
}

function CategoriesPanel({ setup }: { setup: SetupState | null }) {
    const { filters, ledger, setFilters } = useDashboard();
    const copy = useIntlayer("dashboard-home");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const percent = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0, style: "percent" });
    // Keep the denominator stable while a person selects more than one category.
    const split = spendSplit(ledger, filters.range, filters, []);
    const { empty } = useIntlayer("dashboard-ledger");
    const slices = [...split.slices, ...(split.rest ? [split.rest] : [])];
    const firstEntry = setup !== null && setup.spent === 0 && !setup.done.entry;
    const search = searchPatch({
        accounts: filters.accounts,
        categories: filters.categories,
        period: filters.period.key,
        range: filters.choice,
    });
    const nameOf = (slice: SpendSlice) => {
        if (slice.id === "rest") {
            return copy.hero.rest;
        }
        const category = ledger.categories.get(slice.id);
        return category ? categoryName(category) : "";
    };
    const colorOf = (slice: SpendSlice) =>
        slice.id === "rest" ? "var(--color-app-strong)" : (ledger.categories.get(slice.id)?.color ?? NEUTRAL_COLOR);
    const toggle = (id: string) => {
        if (filters.categories.includes(id)) {
            setFilters({ categories: filters.categories.filter((each) => each !== id) });
            return;
        }
        setFilters({ categories: [...filters.categories, id] });
    };
    const body = (slice: SpendSlice) => (
        <RowBody
            amount={money(slice.amount, ledger.currency)}
            color={colorOf(slice)}
            name={nameOf(slice)}
            percent={percent.format(slice.percent / 100)}
            share={slice.share}
        />
    );
    return (
        <section className={CHART_PANEL}>
            <Link
                className="flex min-h-6 min-w-0 items-center gap-1.5"
                search={search}
                to="/insights/breakdown"
                viewTransition={viewTransition("push-left")}
            >
                <h2 className={`${HEADING} wrap-anywhere`}>{copy.pace.categories}</h2>
                <HugeiconsIcon className="text-app-tint shrink-0" icon={ArrowRight02Icon} size={16} strokeWidth={2} />
            </Link>
            {slices.length === 0 ? (
                <div className="mt-5">
                    <p className="text-muted-foreground text-app-label max-w-80">
                        {firstEntry ? copy.hero.emptyLine : copy.hero.quietLine}
                    </p>
                    {filters.accounts.length || filters.categories.length ? (
                        <Button
                            className="mt-3"
                            variant="outline"
                            onClick={() => setFilters({ accounts: [], categories: [] })}
                        >
                            {empty.clearAll}
                        </Button>
                    ) : null}
                </div>
            ) : (
                <div className="mt-4 flex flex-1 flex-col justify-between gap-3">
                    {slices.map((slice) =>
                        slice.id === "rest" ? (
                            <Link
                                className={ROW}
                                key={slice.id}
                                search={search}
                                to="/insights/breakdown"
                                viewTransition={viewTransition("push-left")}
                            >
                                {body(slice)}
                            </Link>
                        ) : (
                            <button
                                aria-pressed={filters.categories.includes(slice.id)}
                                className={`${ROW} aria-pressed:bg-app-selected`}
                                key={slice.id}
                                onClick={() => toggle(slice.id)}
                                type="button"
                            >
                                {body(slice)}
                            </button>
                        )
                    )}
                </div>
            )}
        </section>
    );
}

export function SpentHero({ quiet, setup }: { quiet: boolean; setup: SetupState | null }) {
    return (
        <div className="grid min-w-0 grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,63fr)_minmax(0,37fr)]">
            <PacePanel quiet={quiet} />
            <CategoriesPanel setup={setup} />
        </div>
    );
}
