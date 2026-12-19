import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { wallNoon } from "@outlayr/money/ledger-zone";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useId, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { staggerStyle, useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { addDays, monthEvents, upcomingOf } from "@/lib/recurring";
import type { MonthEvent, RecurringModel, Schedule } from "@/lib/recurring";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";
import { weekStartIso } from "@/lib/week-start";

import { ScheduleAmount, useScheduleMoney } from "./detail";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu } from "./menu";
import { useAccountName, useCategoryLook, useChargeMoney, useDay, useRepeatText } from "./parts";
import { ROW_HEAD, ROW_MAIN, ROW_WRAP } from "./row-style";
import { useEntering } from "./use-entering";

const WEEK = 7;
const SUNDAY = 7;

const shiftMonth = (month: string, by: number) => {
    const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
    return date.toISOString().slice(0, 7);
};

const lastDayOf = (month: string) => addDays(`${shiftMonth(month, 1)}-01`, -1);

/** Monday is 1 and Sunday 7, as the grid lays weeks out. */
const weekdayOf = (day: string) => new Date(wallNoon(day)).getUTCDay() || SUNDAY;

const leadDays = (weekday: number, start: number) => (weekday - start + WEEK) % WEEK;
const trailDays = (weekday: number, start: number) => (start - 1 - weekday + WEEK) % WEEK;

function gridDays(month: string, firstWeekday: number) {
    const start = weekStartIso(firstWeekday);
    const first = `${month}-01`;
    const last = lastDayOf(month);
    const from = addDays(first, -leadDays(weekdayOf(first), start));
    const to = addDays(last, trailDays(weekdayOf(last), start));
    const days: string[] = [];
    for (let day = from; day <= to; day = addDays(day, 1)) {
        days.push(day);
    }
    return days;
}

const spent = (events: readonly MonthEvent[]) =>
    events.filter((event) => !event.schedule.seed.income).reduce((sum, event) => sum + event.worth, 0);

const earned = (events: readonly MonthEvent[]) =>
    events.filter((event) => event.schedule.seed.income).reduce((sum, event) => sum + event.worth, 0);

const eventKey = (event: MonthEvent) => `${event.schedule.id}:${event.day}:${event.kind}`;

const sortEvents = (events: readonly MonthEvent[], locale: string) =>
    events.toSorted((a, b) => a.day.localeCompare(b.day) || a.schedule.name.localeCompare(b.schedule.name, locale));

const weekRangeText = (from: string, to: string, formatDay: (day: string) => string) =>
    from.slice(0, 7) === to.slice(0, 7) ? String(Number(to.slice(8, 10))) : formatDay(to);

function inList(target: EventTarget | null) {
    return (
        target === document.body ||
        target === document.documentElement ||
        (target instanceof Element && target.closest("[data-recurring-list]") !== null)
    );
}

function isField(target: EventTarget | null) {
    return (
        target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null
    );
}

function rowOpeners() {
    return [
        ...document.querySelectorAll<HTMLElement>("[data-recurring-list] [data-month-row] [data-recurring-opener]"),
    ].filter((element) => element.getClientRects().length > 0 && element.closest("[inert]") === null);
}

function moveRowFocus(by: 1 | -1, event: KeyboardEvent) {
    if (!inList(event.target) || isField(event.target)) {
        return;
    }
    const openers = rowOpeners();
    if (openers.length === 0) {
        return;
    }
    const active = document.activeElement;
    let index = -1;
    if (active instanceof HTMLElement) {
        index = openers.findIndex((element) => element === active || element.contains(active));
        if (index === -1) {
            const row = active.closest("[data-month-row]");
            index = row ? openers.findIndex((element) => row.contains(element)) : -1;
        }
    }
    let next: number;
    if (index === -1) {
        next = by === 1 ? 0 : openers.length - 1;
    } else {
        next = (index + by + openers.length) % openers.length;
    }
    openers[next]?.focus();
    event.preventDefault();
}

export interface CalendarProps {
    actions: ScheduleActions;
    day: string | null;
    item?: string | null;
    model: RecurringModel;
    month: string;
    onDay: (day: string) => void;
    onMonth: (month: string | null) => void;
}

function useCalendar({ day, model, month }: Pick<CalendarProps, "day" | "model" | "month">) {
    const { ledger } = useDashboard();
    const days = gridDays(month, ledger.firstWeekday);
    const months = [...new Set(days.map((each) => each.slice(0, 7)))];
    const events = months.flatMap((key) => monthEvents(model, ledger, key));
    const byDay = Map.groupBy(events, (event) => event.day);
    const inMonth = events.filter((event) => event.day.startsWith(month));
    const fallback = month === ledger.today.slice(0, 7) ? ledger.today : (inMonth.at(0)?.day ?? `${month}-01`);
    return { byDay, days, events, firstWeekday: ledger.firstWeekday, inMonth, ledger, selected: day ?? fallback };
}

function MonthRow({
    actions,
    enterIndex,
    event,
    expanded,
    lit,
    onDetails,
    onToggle,
    phone,
    rowKey,
    selected,
}: {
    actions: ScheduleActions;
    enterIndex?: number;
    event: MonthEvent;
    expanded: boolean;
    lit: boolean;
    onDetails: (key: string, schedule: Schedule) => void;
    onToggle: (key: string, open: boolean) => void;
    phone: boolean;
    rowKey: string;
    selected: boolean;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { test } = useIntlayer("dashboard-rules");
    const { ledger } = useDashboard();
    const days = useDay();
    const repeat = useRepeatText();
    const accountName = useAccountName();
    const categoryLook = useCategoryLook();
    const panelId = useId();
    const { schedule } = event;
    const { chain, seed } = schedule;
    const late = event.kind === "due" && event.day < ledger.today;
    const charge = event.kind === "due" ? schedule.due.find((each) => each.day === event.day) : undefined;
    const lateCount = late
        ? Math.max(1, Math.round((Date.parse(ledger.today) - Date.parse(event.day)) / 86_400_000))
        : 0;
    const category = categoryLook(seed.categoryId)?.name ?? test.noCategory.value;
    const account = accountName(seed.accountId);
    let status: ReactNode;
    if (late) {
        status = copy.timeline.daysLate({ count: lateCount });
    } else if (event.kind === "due") {
        status = copy.groups.today;
    } else if (event.kind === "logged") {
        status = copy.drawer.logged;
    } else {
        status = repeat.short(chain.type, chain.every);
    }
    const statusTone = late ? "text-app-danger-text" : "text-muted-foreground";
    const periodic = schedule.next
        ? copy.detail.periodic({
              date: days.day(schedule.next.day, ledger.today),
              repeats: repeat.short(chain.type, chain.every),
          }).value
        : repeat.short(chain.type, chain.every);
    const dayText = days.day(event.day, ledger.today);
    const grid = phone
        ? "grid-cols-[4rem_minmax(0,1fr)_auto] gap-3 px-2.5 py-2"
        : "grid-cols-[4.5rem_minmax(0,1fr)_5.5rem_7rem_5rem_2rem] gap-2 px-2";
    return (
        <div
            className={cn(ROW_WRAP, enterIndex !== undefined && "app-row-in")}
            data-lit={lit || undefined}
            data-month-row={rowKey}
            style={enterIndex === undefined ? undefined : staggerStyle(enterIndex)}
        >
            <Collapsible open={expanded}>
                <div
                    className={cn(
                        ROW_HEAD,
                        "grid w-full min-w-0 items-center",
                        grid,
                        phone ? "min-h-[65px]" : "min-h-[72px]"
                    )}
                    data-lit={lit || undefined}
                    data-row-head
                >
                    <button
                        aria-controls={panelId}
                        aria-current={selected ? "true" : undefined}
                        aria-expanded={expanded}
                        aria-label={`${schedule.name}, ${category}, ${dayText}`}
                        className={ROW_MAIN}
                        data-recurring-opener={rowKey}
                        data-row-main
                        onClick={() => onToggle(rowKey, !expanded)}
                        type="button"
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                        <span
                            className={cn(
                                "dash-figure text-app-label whitespace-nowrap",
                                late && "text-app-danger-text"
                            )}
                        >
                            {dayText}
                        </span>
                        {phone ? (
                            <span className={cn("text-app-caption leading-4 whitespace-nowrap", statusTone)}>
                                {status}
                            </span>
                        ) : null}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-app-body font-medium wrap-anywhere">{schedule.name}</span>
                        <span className="text-muted-foreground text-app-caption truncate">
                            {phone ? category : account}
                        </span>
                    </span>
                    {phone ? null : (
                        <>
                            <span className={cn("text-app-label truncate", statusTone)}>{status}</span>
                            <ScheduleAmount
                                className="text-app-body justify-self-end font-medium"
                                schedule={schedule}
                            />
                            <div className="relative z-10 flex justify-end">
                                {charge ? (
                                    <Button
                                        className="h-8"
                                        onClick={() => actions.log(schedule, charge)}
                                        size="sm"
                                        type="button"
                                        variant="outline"
                                    >
                                        {copy.actions.logIt}
                                    </Button>
                                ) : null}
                            </div>
                            <div className="relative z-10 flex justify-end">
                                <ScheduleMenu actions={actions} dueCharge={charge} schedule={schedule} />
                            </div>
                        </>
                    )}
                    {phone ? (
                        <ScheduleAmount className="text-app-body justify-self-end font-medium" schedule={schedule} />
                    ) : null}
                </div>
                <CollapsibleContent
                    className="border-app-rule h-[var(--collapsible-panel-height)] overflow-hidden border-b opacity-100 transition-[height,opacity] duration-(--duration-app-slide) ease-(--ease-app-slide) data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-(--duration-app-dissolve) data-ending-style:ease-(--ease-app-dissolve) data-starting-style:h-0 data-starting-style:opacity-0 [&[hidden]:not([hidden='until-found'])]:hidden"
                    id={panelId}
                >
                    <div className="min-h-0">
                        {phone ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
                                <span className="text-muted-foreground text-app-label min-w-0 truncate">
                                    {periodic}
                                </span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    {charge ? (
                                        <Button
                                            className="max-sm:min-h-11"
                                            onClick={() => actions.log(schedule, charge)}
                                            size="sm"
                                            type="button"
                                            variant="outline"
                                        >
                                            {copy.actions.logIt}
                                        </Button>
                                    ) : null}
                                    <Button
                                        className="max-sm:min-h-11"
                                        onClick={() => onDetails(rowKey, schedule)}
                                        size="sm"
                                        type="button"
                                        variant="outline"
                                    >
                                        {copy.actions.details}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex min-h-13 items-center justify-between gap-3 px-3 py-2">
                                <span className="flex min-w-0 items-baseline gap-2">
                                    <span className="text-app-body min-w-0 truncate font-medium">{schedule.name}</span>
                                    <span className="dash-figure text-muted-foreground text-app-label truncate">
                                        {periodic}
                                    </span>
                                </span>
                                <Button
                                    onClick={() => onDetails(rowKey, schedule)}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    {copy.actions.details}
                                </Button>
                            </div>
                        )}
                    </div>
                </CollapsibleContent>
            </Collapsible>
        </div>
    );
}

function RailGroup({ children, right }: { children: ReactNode; right: ReactNode }) {
    return (
        <div className="text-muted-foreground border-app-rule text-app-label flex min-h-10 items-center justify-between gap-3 border-b px-2 py-1 font-medium has-[+[data-lit=true]]:border-b-transparent">
            <span className="min-w-0 wrap-anywhere">{children}</span>
            <span className="dash-figure shrink-0 font-normal whitespace-nowrap">{right}</span>
        </div>
    );
}

function RowList({
    actions,
    events,
    enterIndex,
    expandedKey,
    item,
    pickedKey,
    phone,
    today,
    onDetails,
    onToggle,
}: {
    actions: ScheduleActions;
    events: readonly MonthEvent[];
    enterIndex: ReadonlyMap<string, number>;
    expandedKey: string | null;
    item: string | null;
    pickedKey: string | null;
    phone: boolean;
    today: string;
    onDetails: (key: string, schedule: Schedule) => void;
    onToggle: (key: string, open: boolean) => void;
}) {
    const { locale } = useLocale();
    const ordered = sortEvents(events, locale);
    const keys = new Set(ordered.map(eventKey));
    const openKey = expandedKey !== null && keys.has(expandedKey) ? expandedKey : null;
    const matches = item === null ? [] : ordered.filter((event) => event.schedule.id === item);
    const picked = pickedKey === null ? undefined : matches.find((event) => eventKey(event) === pickedKey);
    const chosen = picked ?? matches[0];
    const selectedKey = chosen ? eventKey(chosen) : null;
    const anySelected = selectedKey !== null || openKey !== null;
    return (
        <>
            {ordered.map((event) => {
                const key = eventKey(event);
                const selected = selectedKey === key;
                const open = openKey === key;
                const lit = selected || open || (!anySelected && event.day === today);
                return (
                    <MonthRow
                        actions={actions}
                        enterIndex={enterIndex.get(key)}
                        event={event}
                        expanded={open}
                        key={key}
                        lit={lit}
                        onDetails={onDetails}
                        onToggle={onToggle}
                        phone={phone}
                        rowKey={key}
                        selected={selected}
                    />
                );
            })}
        </>
    );
}

export function CalendarView({ actions, day, item = null, model, month, onDay, onMonth }: CalendarProps) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger, byDay, days, events, inMonth, selected } = useCalendar({ day, model, month });
    const format = useDay();
    const date = useDateFormat();
    const cash = useChargeMoney();
    const ledgerMoney = useScheduleMoney();
    const { locale } = useLocale();
    const phone = useViewport({ below: 80 });
    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [pickedKey, setPickedKey] = useState<string | null>(null);
    const todayMonth = ledger.today.slice(0, 7);
    const { today } = ledger;
    const selectedEvents = sortEvents(byDay.get(selected) ?? [], locale);
    const monthEventsSorted = sortEvents(inMonth, locale);
    const railEvents = day === null ? monthEventsSorted : selectedEvents;
    const enterIndex = useEntering(railEvents.map(eventKey));
    const keys = new Set(railEvents.map(eventKey));
    const openKey = expandedKey !== null && keys.has(expandedKey) ? expandedKey : null;

    const toggle = (key: string, open: boolean) => {
        setExpandedKey((current) => {
            if (open) {
                return key;
            }
            return current === key ? null : current;
        });
    };
    const details = (key: string, schedule: Schedule) => {
        setPickedKey(key);
        actions.open(schedule, key);
    };

    useHotkeys(
        [
            { callback: (event) => moveRowFocus(1, event), hotkey: "J" },
            { callback: (event) => moveRowFocus(-1, event), hotkey: "K" },
            {
                callback: (event) => {
                    if (openKey === null || !inList(event.target) || isField(event.target)) {
                        return;
                    }
                    event.preventDefault();
                    setExpandedKey(null);
                    document
                        .querySelector<HTMLElement>(
                            `[data-recurring-list] [data-recurring-opener="${CSS.escape(openKey)}"]`
                        )
                        ?.focus();
                },
                hotkey: "Escape",
            },
        ],
        { enabled: item === null, ignoreDefaultPrevented: true }
    );

    const selectDay = (target: string) => {
        onDay(target);
    };

    const monthNav = (full: boolean) => (
        <div className={cn("border-app-rule flex min-h-13 items-center gap-0.5 border-b px-1", full && "w-full")}>
            <Button
                aria-label={copy.calendar.previousMonth.value}
                className="size-7 max-xl:size-10"
                onClick={() => onMonth(shiftMonth(month, -1))}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
            </Button>
            <h2 aria-live="polite" className="text-app-title mx-1 font-semibold whitespace-nowrap">
                {format.monthYear(month)}
            </h2>
            <Button
                aria-label={copy.calendar.nextMonth.value}
                className="size-7 max-xl:size-10"
                onClick={() => onMonth(shiftMonth(month, 1))}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={ArrowRight01Icon} size={16} />
            </Button>
            <Button
                className={cn("max-sm:min-h-11", full ? "ms-auto" : "ms-2")}
                onClick={() => onMonth(null)}
                size="sm"
                type="button"
                variant="outline"
            >
                {copy.calendar.today}
            </Button>
        </div>
    );

    if (inMonth.length === 0) {
        return (
            <div className="flex min-w-0 flex-col" data-recurring-list tabIndex={-1}>
                {monthNav(true)}
                <Empty className="gap-3 border-0 p-0 py-24">
                    <EmptyHeader className="gap-2">
                        <EmptyTitle className="text-app-heading font-semibold tracking-tight">
                            {copy.calendar.emptyMonth({ month: format.month(month) })}
                        </EmptyTitle>
                        <EmptyDescription className="text-app-label text-muted-foreground max-w-[380px]">
                            {copy.calendar.emptyMonthLine}
                        </EmptyDescription>
                    </EmptyHeader>
                    {month === todayMonth ? null : (
                        <EmptyContent>
                            <Button onClick={() => onMonth(null)} size="sm" type="button" variant="outline">
                                {copy.calendar.backToMonth({ month: format.month(todayMonth) })}
                            </Button>
                        </EmptyContent>
                    )}
                </Empty>
            </div>
        );
    }

    const [nextEvent] = events
        .filter((event) => event.kind !== "logged" && event.day > selected)
        .toSorted((a, b) => a.day.localeCompare(b.day) || a.schedule.name.localeCompare(b.schedule.name, locale));
    const nextUpcoming = nextEvent
        ? undefined
        : upcomingOf(model, ledger)
              .filter((row) => row.charge.day > selected)
              .toSorted(
                  (a, b) =>
                      a.charge.day.localeCompare(b.charge.day) || a.schedule.name.localeCompare(b.schedule.name, locale)
              )[0];
    const nextAfter = nextEvent?.day ?? nextUpcoming?.charge.day ?? null;
    const nextName = nextEvent?.schedule.name ?? nextUpcoming?.schedule.name ?? "";

    const gridColumns = 7;
    const weeks: string[][] = [];
    for (let index = 0; index < days.length; index += gridColumns) {
        weeks.push(days.slice(index, index + gridColumns));
    }

    const moveDayFocus = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
        const dayButton = event.currentTarget;
        const current = days.indexOf(dayButton.dataset.day ?? "");
        if (current === -1) {
            return;
        }
        let next = current;
        if (event.key === "ArrowLeft") {
            next = current - 1;
        } else if (event.key === "ArrowRight") {
            next = current + 1;
        } else if (event.key === "ArrowUp") {
            next = current - WEEK;
        } else if (event.key === "ArrowDown") {
            next = current + WEEK;
        } else {
            return;
        }
        const nextDay = days[next];
        if (nextDay === undefined) {
            return;
        }
        event.preventDefault();
        const grid = dayButton.closest<HTMLElement>("[data-month-grid]");
        grid?.querySelector<HTMLElement>(`[data-day="${nextDay}"]`)?.focus();
    };

    const logged = monthEventsSorted.filter((event) => event.kind === "logged");
    const due = monthEventsSorted.filter((event) => event.kind === "due");
    const planned = monthEventsSorted.filter((event) => event.kind === "planned");
    const dueSpend = spent(due);
    const paymentCount = (count: number) =>
        count === 1 ? copy.detail.paymentsOne : copy.detail.payments({ count: String(count) });

    const railHeader =
        day === null ? (
            <div className="border-app-rule flex min-h-13 items-center justify-between gap-3 border-b px-2">
                <h2 className="text-app-title min-w-0 font-semibold wrap-anywhere">
                    {copy.calendar.monthPayments({ month: format.month(month) })}
                </h2>
                <span className="text-muted-foreground text-app-label shrink-0">
                    {copy.calendar.scheduled({ count: String(monthEventsSorted.length) })}
                </span>
            </div>
        ) : (
            <div className="border-app-rule flex min-h-13 items-center justify-between gap-3 border-b px-2">
                <h2 className="text-app-title min-w-0 font-semibold wrap-anywhere">{date.full(selected)}</h2>
                {selectedEvents.length > 0 ? (
                    <span className="text-muted-foreground text-app-label shrink-0">
                        {paymentCount(selectedEvents.length)}
                    </span>
                ) : null}
            </div>
        );

    const dayHeader = (
        <div className="border-app-rule flex min-h-10 items-center justify-between gap-3 border-b px-2 py-1">
            <h2 className="text-app-label text-muted-foreground min-w-0 font-medium wrap-anywhere">
                {selected === today
                    ? copy.calendar.todayHeading({ date: format.day(selected, today) })
                    : date.full(selected)}
            </h2>
            {selectedEvents.length > 0 ? (
                <span className="text-muted-foreground text-app-label shrink-0">
                    {paymentCount(selectedEvents.length)}
                </span>
            ) : null}
        </div>
    );

    const emptyDay = (
        <div className="flex min-w-0 flex-col px-2">
            <Empty className="gap-3 border-0 p-0 py-20">
                <EmptyHeader className="gap-2">
                    <EmptyTitle className="text-app-heading font-semibold tracking-tight">
                        {copy.calendar.nothingOn}
                    </EmptyTitle>
                    {nextAfter === null ? null : (
                        <EmptyDescription className="text-app-label text-muted-foreground max-w-[380px]">
                            {copy.calendar.nextCharge({
                                date: format.day(nextAfter, today),
                                name: nextName,
                            })}
                        </EmptyDescription>
                    )}
                </EmptyHeader>
                {nextAfter === null ? null : (
                    <EmptyContent>
                        <Button onClick={() => selectDay(nextAfter)} size="sm" type="button" variant="outline">
                            {copy.calendar.showDay({ date: format.day(nextAfter, today) })}
                        </Button>
                    </EmptyContent>
                )}
            </Empty>
        </div>
    );

    const dayList =
        selectedEvents.length > 0 ? (
            <RowList
                actions={actions}
                events={selectedEvents}
                enterIndex={enterIndex}
                expandedKey={expandedKey}
                item={item}
                pickedKey={pickedKey}
                phone={phone}
                today={today}
                onDetails={details}
                onToggle={toggle}
            />
        ) : null;

    const monthList = (
        <>
            {logged.length > 0 ? (
                <RowList
                    actions={actions}
                    events={logged}
                    enterIndex={enterIndex}
                    expandedKey={expandedKey}
                    item={item}
                    pickedKey={pickedKey}
                    phone={false}
                    today={today}
                    onDetails={details}
                    onToggle={toggle}
                />
            ) : null}
            {due.length > 0 ? (
                <>
                    <RailGroup right={ledgerMoney.ledger(dueSpend)}>{copy.calendar.dueNow}</RailGroup>
                    <RowList
                        actions={actions}
                        events={due}
                        enterIndex={enterIndex}
                        expandedKey={expandedKey}
                        item={item}
                        pickedKey={pickedKey}
                        phone={false}
                        today={today}
                        onDetails={details}
                        onToggle={toggle}
                    />
                </>
            ) : null}
            {planned.length > 0 ? (
                <>
                    <RailGroup right={paymentCount(planned.length)}>{copy.calendar.laterThisMonth}</RailGroup>
                    <RowList
                        actions={actions}
                        events={planned}
                        enterIndex={enterIndex}
                        expandedKey={expandedKey}
                        item={item}
                        pickedKey={pickedKey}
                        phone={false}
                        today={today}
                        onDetails={details}
                        onToggle={toggle}
                    />
                </>
            ) : null}
        </>
    );

    let railBody: ReactNode;
    if (day === null) {
        railBody = monthList;
    } else if (selectedEvents.length === 0) {
        railBody = emptyDay;
    } else {
        railBody = dayList;
    }

    const rail = phone ? (
        <div className="border-app-rule min-w-0 border-t">
            {dayHeader}
            {selectedEvents.length > 0 ? (
                <RowList
                    actions={actions}
                    events={selectedEvents}
                    enterIndex={enterIndex}
                    expandedKey={expandedKey}
                    item={item}
                    pickedKey={pickedKey}
                    phone
                    today={today}
                    onDetails={details}
                    onToggle={toggle}
                />
            ) : (
                emptyDay
            )}
        </div>
    ) : (
        <aside className="xl:border-app-rule min-w-0 flex-1 xl:border-s xl:ps-5">
            {railHeader}
            {railBody}
        </aside>
    );

    return (
        <div className="flex min-w-0 flex-col xl:flex-row xl:items-start xl:gap-6" data-recurring-list tabIndex={-1}>
            <div className="min-w-0 xl:w-80 xl:shrink-0">
                {monthNav(false)}
                <div className="pt-4">
                    <div className="text-muted-foreground text-app-label grid grid-cols-7 text-center font-medium">
                        {days.slice(0, WEEK).map((each) => (
                            <span className="py-1.5" key={each}>
                                {format.weekdayShort(each)}
                            </span>
                        ))}
                    </div>
                    <div data-month-grid>
                        {weeks.map((week) => {
                            const from = week[0] ?? `${month}-01`;
                            const to = week.at(-1) ?? from;
                            const weekEvents = events.filter((event) => event.day >= from && event.day <= to);
                            const total = spent(weekEvents);
                            return (
                                <div className="border-app-rule border-b py-2.5" key={from}>
                                    <div className="grid grid-cols-7">
                                        {week.map((each) => {
                                            const outside = !each.startsWith(month);
                                            const isSelected = each === selected;
                                            const dayEvents = byDay.get(each) ?? [];
                                            const late = dayEvents.some(
                                                (event) => event.kind === "due" && event.day < today
                                            );
                                            let tone = "text-app-ink";
                                            if (late) {
                                                tone = "text-app-danger-text";
                                            } else if (outside) {
                                                tone = "text-muted-foreground";
                                            }
                                            return (
                                                <button
                                                    aria-label={`${format.day(each, today)}, ${
                                                        dayEvents.length === 1
                                                            ? copy.chargesOne.value
                                                            : copy.charges({ count: String(dayEvents.length) }).value
                                                    }`}
                                                    aria-pressed={isSelected}
                                                    className={cn(
                                                        "rounded-app-sm after:rounded-app-sm relative flex h-[38px] min-w-0 flex-col items-center gap-0.75 pt-1 transition-[background-color,color] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none after:pointer-events-none after:absolute after:inset-0 after:content-[''] focus-visible:after:shadow-[inset_0_0_0_2px_var(--color-app-tint)]",
                                                        isSelected &&
                                                            "bg-app-fill after:shadow-[inset_0_0_0_1px_var(--color-app-tint)]",
                                                        tone
                                                    )}
                                                    data-day={each}
                                                    key={each}
                                                    onClick={() => onDay(each)}
                                                    onKeyDown={moveDayFocus}
                                                    tabIndex={isSelected ? 0 : -1}
                                                    type="button"
                                                >
                                                    <span className="dash-figure text-app-label leading-5">
                                                        {Number(each.slice(8, 10))}
                                                    </span>
                                                    <span
                                                        aria-hidden
                                                        className={cn(
                                                            "block size-1 rounded-full bg-current",
                                                            dayEvents.length === 0 && "opacity-0",
                                                            outside && dayEvents.length > 0 && "opacity-45"
                                                        )}
                                                    />
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <div className="text-app-label flex items-center justify-between px-2.5 py-1">
                                        <span className="text-muted-foreground">
                                            {copy.calendar.weekRange({
                                                from: date.day(from),
                                                to: weekRangeText(from, to, (each) => date.day(each)),
                                            })}
                                        </span>
                                        <span
                                            className={cn(
                                                "dash-figure",
                                                total > 0 ? "font-medium" : "text-muted-foreground"
                                            )}
                                        >
                                            {cash.plain(total)}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    <dl className="border-app-rule mt-1 border-t">
                        <div className="border-app-rule text-app-label flex min-h-10 items-center justify-between gap-3 border-b py-2.5">
                            <dt>{copy.calendar.monthSpending({ month: format.month(month) })}</dt>
                            <dd className="dash-figure font-medium">{cash.plain(spent(inMonth))}</dd>
                        </div>
                        <div className="text-app-label flex min-h-10 items-center justify-between gap-3 py-2.5">
                            <dt>{copy.calendar.income}</dt>
                            <dd className="dash-figure text-app-income font-medium">
                                {cash.signed(earned(inMonth), true)}
                            </dd>
                        </div>
                    </dl>
                </div>
            </div>
            {rail}
        </div>
    );
}
