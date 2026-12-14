import { Badge } from "panelui-web/badge";
import { Frame } from "panelui-web/frame";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { lastPriceChange, monthEvents, upcomingBuckets, upcomingOf } from "@/lib/recurring";
import type { RecurringModel, UpcomingBucket, UpcomingRow } from "@/lib/recurring";

import { DetectedStrip } from "./detected";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu } from "./menu";
import { PriceChip, ScheduleTile, useAccountName, useChargeMoney, useDay, useRepeatText } from "./parts";
import type { RecurringSearch, SetRecurringSearch } from "./search";
import { tabOf } from "./search";

type Ledger = ReturnType<typeof useDashboard>["ledger"];

interface UpcomingView {
    buckets: UpcomingBucket[];
    rows: UpcomingRow[];
}

const upcomingMemo = new WeakMap<RecurringModel, Map<string, UpcomingView>>();

/** Kept per model: the compiled timeline shares a scope with the open item, and stepping must not rebuild every row. */
export function upcomingView(model: RecurringModel, ledger: Ledger): UpcomingView {
    const memo = upcomingMemo.get(model) ?? new Map<string, UpcomingView>();
    upcomingMemo.set(model, memo);
    const key = `${ledger.today}|${ledger.firstWeekday}`;
    const kept = memo.get(key);
    if (kept) {
        return kept;
    }
    const rows = upcomingOf(model, ledger);
    const view = { buckets: upcomingBuckets(rows, ledger.today, ledger.firstWeekday), rows };
    memo.set(key, view);
    return view;
}

const DAY_MS = 86_400_000;

const nextMonthOf = (today: string) =>
    new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** A tray with its count beside the title and a quiet figure, the action or both at the end. */
export function SideCard({
    action,
    aside,
    children,
    count,
    foot,
    title,
}: {
    action?: ReactNode;
    aside?: ReactNode;
    children: ReactNode;
    count?: number;
    foot?: ReactNode;
    title: ReactNode;
}) {
    return (
        <Frame className="min-w-0">
            <Frame.Header className="flex flex-row items-center gap-2">
                <Frame.Title as="h2" className="flex items-center gap-2.5 whitespace-nowrap">
                    {title}
                    {count === undefined ? null : (
                        <span className="dash-figure text-app-tint bg-app-tint/12 text-app-caption rounded-md px-1.5 leading-5 font-medium">
                            {count}
                        </span>
                    )}
                </Frame.Title>
                <span className="ml-auto flex items-center">
                    {aside ? <span className="dash-figure text-muted-foreground text-app-label">{aside}</span> : null}
                    {action}
                </span>
            </Frame.Header>
            <Frame.Panel className="px-5 py-2">{children}</Frame.Panel>
            {foot ? <Frame.Footer className="text-muted-foreground text-app-label!">{foot}</Frame.Footer> : null}
        </Frame>
    );
}

export function Foot({ children }: { children: ReactNode }) {
    return (
        <div className="text-muted-foreground text-app-label mt-auto flex flex-wrap items-center gap-2 py-3.5 ps-4 pe-6">
            {children}
        </div>
    );
}

/** A table's group row, kept for All. */
export function SectionHeader({
    count,
    income,
    spend,
    title,
    tone = "text-muted-foreground",
}: {
    count: number;
    income?: number;
    spend?: number;
    title: ReactNode;
    tone?: string;
}) {
    const cash = useChargeMoney();
    return (
        <div className="bg-muted/35 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-1">
            <span className={`text-app-caption font-medium ${tone}`}>{title}</span>
            <span className="dash-figure text-muted-foreground text-app-caption">{count}</span>
            <span className="ms-auto flex items-center gap-3">
                {income !== undefined && income > 0 ? (
                    <span className="dash-figure text-app-income text-app-caption">{cash.signed(income, true)}</span>
                ) : null}
                {spend !== undefined && spend > 0 ? (
                    <span className="dash-figure text-app-spend text-app-caption">{cash.signed(spend, false)}</span>
                ) : null}
            </span>
        </div>
    );
}

function totalsOf(rows: readonly UpcomingRow[]) {
    let income = 0;
    let spend = 0;
    for (const row of rows) {
        if (row.schedule.seed.income) {
            income += row.schedule.worth;
        } else {
            spend += row.schedule.worth;
        }
    }
    return { income, spend };
}

function BucketTitle({ bucket }: { bucket: UpcomingBucket }) {
    const copy = useIntlayer("dashboard-recurring");
    const days = useDay();
    const { ledger } = useDashboard();
    const month = bucket.month ?? "";
    if (bucket.kind === "overdue") {
        return copy.timeline.overdue;
    }
    if (bucket.kind === "today") {
        return copy.groups.today;
    }
    if (bucket.kind === "week") {
        return copy.timeline.thisWeek;
    }
    if (bucket.kind === "rest") {
        return copy.timeline.laterIn({ month: days.month(month) });
    }
    if (bucket.kind === "month") {
        return month.slice(0, 4) === ledger.today.slice(0, 4) ? days.month(month) : days.monthYear(month);
    }
    return copy.groups.later;
}

function BucketHeader({ bucket }: { bucket: UpcomingBucket }) {
    const { income, spend } = totalsOf(bucket.rows);
    let tone = "text-muted-foreground";
    if (bucket.kind === "overdue") {
        tone = "text-destructive";
    } else if (bucket.kind === "today") {
        tone = "text-app-warn";
    }
    return (
        <SectionHeader
            count={bucket.rows.length}
            income={income}
            spend={spend}
            title={<BucketTitle bucket={bucket} />}
            tone={tone}
        />
    );
}

function TimelineRow({
    actions,
    change,
    first,
    row,
    selected,
}: {
    actions: ScheduleActions;
    change: ReturnType<typeof lastPriceChange>;
    first: boolean;
    row: UpcomingRow;
    selected: boolean;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const days = useDay();
    const repeat = useRepeatText();
    const accountName = useAccountName();
    const cash = useChargeMoney();
    const { charge, schedule } = row;
    const { income } = schedule.seed;
    const { day } = charge;
    const late = Math.round((Date.parse(ledger.today) - Date.parse(day)) / DAY_MS);
    const frequency = repeat.short(schedule.chain.type, schedule.chain.every);
    const account = accountName(schedule.seed.accountId);
    return (
        <div
            aria-current={selected ? "true" : undefined}
            className={`app-rise-in group relative border-b last:border-0 ${selected ? "bg-app-tint/10" : "hover:bg-app-hover"}`}
        >
            <button
                className="focus-visible:ring-ring grid min-h-15 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 ps-3 pe-11 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset sm:gap-3 sm:ps-4 sm:pe-12 @min-[48rem]:grid-cols-[minmax(0,2fr)_7rem_minmax(0,1fr)_minmax(0,1fr)_minmax(7rem,auto)]"
                data-recurring-opener={`${schedule.id}:${day}`}
                onClick={() => actions.open(schedule, `${schedule.id}:${day}`)}
                type="button"
            >
                <span className="flex min-w-0 items-center gap-2.5">
                    <ScheduleTile name={schedule.name} seed={schedule.seed} size="md" />
                    <span className="min-w-0">
                        <span className="text-app-body block font-medium wrap-anywhere">{schedule.name}</span>
                        <span className="text-muted-foreground text-app-caption block wrap-anywhere @min-[48rem]:hidden">
                            <span className="dash-figure">{days.day(day, ledger.today)}</span> · {frequency}
                        </span>
                        <span className="flex flex-wrap items-center gap-1">
                            {late > 0 ? (
                                <Badge
                                    className="text-app-caption! bg-destructive/12 text-destructive rounded-app-md h-auto min-h-6 max-w-full px-1 font-medium wrap-anywhere whitespace-normal"
                                    variant="secondary"
                                >
                                    {copy.timeline.daysLate({ count: late })}
                                </Badge>
                            ) : null}
                            {day === ledger.today ? (
                                <Badge
                                    className="text-app-caption! bg-app-warn/14 text-app-warn rounded-app-md h-auto min-h-6 max-w-full px-1 font-medium wrap-anywhere whitespace-normal"
                                    variant="secondary"
                                >
                                    {copy.badge.today}
                                </Badge>
                            ) : null}
                            {change ? <PriceChip change={change} income={income} /> : null}
                        </span>
                    </span>
                </span>
                <span className={`hidden flex-col @min-[48rem]:flex ${first ? "" : "opacity-0"}`}>
                    <span className="dash-figure text-app-label">{days.day(day, ledger.today)}</span>
                    <span className="text-muted-foreground text-app-caption">{days.weekdayShort(day)}</span>
                </span>
                <span className="text-muted-foreground text-app-label hidden wrap-anywhere @min-[48rem]:block">
                    {account}
                </span>
                <span className="text-muted-foreground text-app-label hidden wrap-anywhere @min-[48rem]:block">
                    {frequency}
                </span>
                <span
                    className={`dash-figure text-app-body text-end font-medium whitespace-nowrap ${income ? "text-app-income" : "text-app-spend"}`}
                >
                    {cash.signed(schedule.worth, income)}
                </span>
            </button>
            <div className="absolute end-2 top-1/2 flex -translate-y-1/2 items-center">
                <ScheduleMenu actions={actions} dueCharge={row.due ? charge : undefined} schedule={schedule} />
            </div>
        </div>
    );
}

function TimelineFooter({ model, rows }: { model: RecurringModel; rows: readonly UpcomingRow[] }) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const days = useDay();
    const cash = useChargeMoney();
    const later = rows.filter((row) => row.group === "later");
    const shown = rows.filter((row) => row.group !== "later");
    const last = (shown.at(-1) ?? rows.at(-1))?.charge.day;
    if (last === undefined) {
        return null;
    }
    const nextMonth = nextMonthOf(ledger.today);
    const events = monthEvents(model, ledger, nextMonth);
    const spend = events.filter((event) => !event.schedule.seed.income).reduce((sum, event) => sum + event.worth, 0);
    const income = events.filter((event) => event.schedule.seed.income).reduce((sum, event) => sum + event.worth, 0);
    return (
        <div className="text-muted-foreground text-app-label flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-3">
            <span>
                {later.length > 0 && shown.length > 0
                    ? copy.timeline.throughMore({ count: String(later.length), date: days.day(last, ledger.today) })
                    : copy.timeline.through({ date: days.day(last, ledger.today) })}
            </span>
            <span className="ms-auto flex flex-wrap items-center gap-x-4 gap-y-1">
                {spend > 0 ? (
                    <span>
                        {copy.timeline.monthSpend({
                            amount: cash.plain(spend),
                            month: days.month(nextMonth),
                        })}
                    </span>
                ) : null}
                {income > 0 ? <span>{copy.timeline.monthIncome({ amount: cash.plain(income) })}</span> : null}
            </span>
        </div>
    );
}

export function UpcomingTimeline({
    actions,
    model,
    onConfirmAll,
    onOpenCandidate,
    search,
    setSearch,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    onConfirmAll: () => void;
    onOpenCandidate: (key: string) => void;
    search: RecurringSearch;
    setSearch: SetRecurringSearch;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const tab = tabOf(search);
    const { buckets, rows } = upcomingView(model, ledger);
    const showTimeline = tab !== "detected" || model.candidates.length === 0;
    return (
        <div className="flex min-w-0 flex-col" data-recurring-list tabIndex={-1}>
            <DetectedStrip
                actions={actions}
                candidates={model.candidates}
                expanded={tab === "detected"}
                onCollapse={() => setSearch({ tab: null })}
                onConfirmAll={onConfirmAll}
                onExpand={() => setSearch({ tab: "detected" })}
                onSelect={onOpenCandidate}
                selected={search.item ?? null}
            />
            {showTimeline && rows.length === 0 ? (
                <p className="text-muted-foreground text-app-label px-4 py-12 text-center">
                    {copy.timeline.nothingScheduled}
                </p>
            ) : null}
            {showTimeline && rows.length > 0 ? (
                <>
                    {buckets.map((bucket) => (
                        <section key={`${bucket.kind}:${bucket.month ?? ""}`}>
                            <BucketHeader bucket={bucket} />
                            {bucket.rows.map((row, index) => (
                                <TimelineRow
                                    actions={actions}
                                    change={lastPriceChange(model.history.get(row.schedule.id) ?? [])}
                                    first={bucket.rows[index - 1]?.charge.day !== row.charge.day}
                                    key={`${row.schedule.id}:${row.charge.day}`}
                                    row={row}
                                    selected={search.item === row.schedule.id}
                                />
                            ))}
                        </section>
                    ))}
                    <TimelineFooter model={model} rows={rows} />
                </>
            ) : null}
        </div>
    );
}
