import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { staggerStyle, useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { upcomingBuckets, upcomingOf } from "@/lib/recurring";
import type { RecurringModel, Schedule, UpcomingBucket, UpcomingRow } from "@/lib/recurring";
import { cn } from "@/lib/utils";

import { HistoryRows, NextCharges, ScheduleAmount, lateDays, useRepeatLabel, useScheduleMoney } from "./detail";
import { DetectedStrip } from "./detected";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu } from "./menu";
import { useAccountName, useCategoryLook, useDay, useRepeatText } from "./parts";
import type { RecurringSearch, SetRecurringSearch } from "./search";
import { tabOf } from "./search";

type Ledger = ReturnType<typeof useDashboard>["ledger"];

interface UpcomingView {
    buckets: UpcomingBucket[];
    rows: UpcomingRow[];
}

const upcomingMemo = new WeakMap<RecurringModel, Map<string, UpcomingView>>();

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

const ROW_KEY = (row: UpcomingRow) => `${row.schedule.id}:${row.charge.day}`;

interface AgendaGroup {
    key: string;
    kind: "due" | "later" | "month" | "rest";
    month: string | null;
    rows: UpcomingRow[];
}

function groupRows(rows: readonly UpcomingRow[], today: string): AgendaGroup[] {
    const groups = new Map<string, AgendaGroup>();
    const add = (key: string, init: () => Omit<AgendaGroup, "rows">, row: UpcomingRow) => {
        let group = groups.get(key);
        if (!group) {
            group = { ...init(), rows: [] };
            groups.set(key, group);
        }
        group.rows.push(row);
    };
    const month = today.slice(0, 7);
    for (const row of rows) {
        const { day } = row.charge;
        if (row.group === "later") {
            add("later", () => ({ key: "later", kind: "later", month: null }), row);
        } else if (day <= today) {
            add("due", () => ({ key: "due", kind: "due", month: null }), row);
        } else if (day.slice(0, 7) === month) {
            add(`rest:${month}`, () => ({ key: `rest:${month}`, kind: "rest", month }), row);
        } else {
            const key = day.slice(0, 7);
            add(`month:${key}`, () => ({ key: `month:${key}`, kind: "month", month: key }), row);
        }
    }
    return [...groups.values()];
}

function GroupHeader({ group }: { group: AgendaGroup }) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const days = useDay();
    const cash = useScheduleMoney();
    let title: ReactNode;
    if (group.kind === "due") {
        title = copy.kpi.dueNow;
    } else if (group.kind === "rest") {
        title = copy.timeline.laterIn({ month: days.month(group.month ?? ledger.today.slice(0, 7)) });
    } else if (group.kind === "later") {
        title = copy.groups.later;
    } else {
        const month = group.month ?? ledger.today.slice(0, 7);
        title = month.slice(0, 4) === ledger.today.slice(0, 4) ? days.month(month) : days.monthYear(month);
    }
    const spend =
        group.kind === "due"
            ? group.rows.filter((row) => !row.schedule.seed.income).reduce((sum, row) => sum + row.schedule.worth, 0)
            : null;
    return (
        <div className="text-muted-foreground border-app-rule text-app-label flex min-h-10 items-center justify-between gap-3 border-b px-2 py-1 font-medium has-[+[data-lit=true]]:border-b-transparent">
            <span className="min-w-0 wrap-anywhere">{title}</span>
            {spend === null ? (
                <span className="text-app-label shrink-0 font-normal">
                    {group.rows.length === 1 ? copy.chargesOne : copy.charges({ count: String(group.rows.length) })}
                </span>
            ) : (
                <span className="dash-figure text-muted-foreground shrink-0 font-normal whitespace-nowrap">
                    {cash.ledger(spend)}
                </span>
            )}
        </div>
    );
}

function InlineFact({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-9 items-center justify-between gap-3 border-b py-2">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="min-w-0 text-end wrap-anywhere">{children}</span>
        </div>
    );
}

function ExpandedContent({
    actions,
    model,
    onCollapse,
    onDetails,
    row,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    onCollapse: () => void;
    onDetails: () => void;
    row: UpcomingRow;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const date = useDateFormat();
    const accountName = useAccountName();
    const repeatLabel = useRepeatLabel();
    const { charge, schedule } = row;
    const { chain, seed, state } = schedule;
    const history = model.history.get(schedule.id) ?? [];
    const { next } = schedule;
    const ending = chain.endDay === null ? copy.form.never.value : date.full(chain.endDay);
    return (
        <>
            <div className="min-w-0 px-3 pt-3 pb-5 @max-[47.99rem]:hidden">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-app-title min-w-0 font-semibold wrap-anywhere">{schedule.name}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {state === "stopped" ? null : (
                            <Button onClick={() => actions.edit(schedule)} size="sm" type="button" variant="outline">
                                {copy.actions.edit}
                            </Button>
                        )}
                        {state === "active" ? (
                            <Button onClick={() => actions.pause(schedule)} size="sm" type="button" variant="ghost">
                                {copy.actions.pause}
                            </Button>
                        ) : null}
                        <Button onClick={onDetails} size="sm" type="button" variant="outline">
                            {copy.actions.details}
                        </Button>
                        <Button
                            aria-label={copy.close.value}
                            onClick={onCollapse}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={Cancel01Icon} size={17} />
                        </Button>
                    </div>
                </div>
                <div className="border-app-rule mt-4 grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,1.05fr)] gap-x-6 [&>*+*]:border-s [&>*+*]:ps-6">
                    <section className="min-w-0">
                        <h4 className="text-app-title font-semibold">{copy.drawer.details}</h4>
                        <div className="mt-1">
                            {seed.accountId === null ? null : (
                                <InlineFact label={copy.fields.account}>{accountName(seed.accountId)}</InlineFact>
                            )}
                            <InlineFact label={copy.fields.repeats}>{repeatLabel(schedule)}</InlineFact>
                            {state === "active" ? <InlineFact label={copy.fields.ending}>{ending}</InlineFact> : null}
                        </div>
                    </section>
                    <div className="min-w-0">
                        <NextCharges className="" schedule={schedule} />
                    </div>
                    <section className="min-w-0">
                        <h4 className="text-app-title font-semibold">{copy.detail.history}</h4>
                        <div className="mt-1">
                            <HistoryRows compact entries={history} income={seed.income} />
                        </div>
                    </section>
                </div>
            </div>
            <div className="min-w-0 px-2 pb-4 @min-[48rem]:hidden">
                {seed.accountId === null ? null : (
                    <InlineFact label={copy.fields.account}>{accountName(seed.accountId)}</InlineFact>
                )}
                <InlineFact label={copy.fields.nextCharge}>
                    {next ? date.full(next.day) : copy.detail.none.value}
                </InlineFact>
                <div className="mt-3 flex items-center justify-between gap-2">
                    <Button className="min-h-11" onClick={onDetails} size="sm" type="button" variant="outline">
                        {copy.actions.details}
                    </Button>
                    {row.due ? (
                        <Button
                            className="min-h-11"
                            onClick={() => actions.log(schedule, charge)}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            {copy.actions.logIt}
                        </Button>
                    ) : null}
                </div>
            </div>
        </>
    );
}

const GRID =
    "grid items-center gap-x-3 px-2 @min-[48rem]:gap-x-4 @min-[48rem]:px-3 @max-[47.99rem]:grid-cols-[minmax(64px,auto)_minmax(0,1fr)_auto] @min-[48rem]:grid-cols-[5.5rem_minmax(0,1.5fr)_minmax(0,1fr)_minmax(6rem,auto)_5rem_2rem]";
const HEAD =
    "group/rowhead relative min-h-15 border-app-rule border-b py-2 transition-colors duration-150 hover:bg-app-hover active:bg-app-rule data-[lit=true]:border-b-transparent data-[lit=true]:bg-app-fill data-[lit=true]:hover:bg-app-fill @max-[47.99rem]:min-h-[65px] after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-app-sm after:content-[''] data-[lit=true]:after:shadow-[inset_0_0_0_1px_var(--color-app-tint)] has-[[data-row-main]:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--color-app-tint)]";
const MAIN =
    "grid w-full min-w-0 grid-cols-subgrid appearance-none border-0 bg-transparent p-0 text-start font-[inherit] text-[inherit] outline-none after:absolute after:inset-0 after:z-0 @max-[47.99rem]:col-span-3 @min-[48rem]:col-span-4";

function AgendaRow({
    actions,
    enterIndex,
    expanded,
    lit,
    model,
    onOpenChange,
    onOpenDetails,
    row,
    rowKey,
    selected,
}: {
    actions: ScheduleActions;
    enterIndex?: number;
    expanded: boolean;
    lit: boolean;
    model: RecurringModel;
    onOpenChange: (key: string, open: boolean) => void;
    onOpenDetails: (key: string, schedule: Schedule) => void;
    row: UpcomingRow;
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
    const mainRef = useRef<HTMLButtonElement>(null);
    const panelId = useId();
    const { charge, schedule } = row;
    const { day } = charge;
    const late = day < ledger.today ? lateDays(day, ledger.today) : 0;
    const today = day === ledger.today;
    const frequency = repeat.short(schedule.chain.type, schedule.chain.every);
    const account = accountName(schedule.seed.accountId);
    const category = categoryLook(schedule.seed.categoryId)?.name ?? test.noCategory.value;
    const collapse = () => {
        onOpenChange(rowKey, false);
        mainRef.current?.focus();
    };
    let subline: ReactNode = null;
    if (late > 0) {
        subline = (
            <span className="text-app-danger-text text-app-caption leading-4">
                {copy.timeline.daysLate({ count: late })}
            </span>
        );
    } else if (today) {
        subline = <span className="text-muted-foreground text-app-caption leading-4">{copy.groups.today}</span>;
    }
    return (
        <div
            className={cn(
                "relative data-[lit=true]:z-10 has-[+[data-lit=true]]:[&_[data-row-head]]:border-b-transparent",
                enterIndex !== undefined && "app-row-in"
            )}
            data-agenda-row={rowKey}
            data-lit={lit || undefined}
            style={enterIndex === undefined ? undefined : staggerStyle(enterIndex)}
        >
            <Collapsible onOpenChange={(open) => onOpenChange(rowKey, open)} open={expanded}>
                <div className={cn(GRID, HEAD)} data-lit={lit || undefined} data-row-head>
                    <CollapsibleTrigger
                        ref={mainRef}
                        render={
                            <button
                                aria-current={selected ? "true" : undefined}
                                aria-label={`${schedule.name}, ${category}, ${days.day(day, ledger.today)}`}
                                className={MAIN}
                                data-recurring-opener={rowKey}
                                data-row-main
                                type="button"
                            />
                        }
                    >
                        <span className="flex min-w-0 flex-col gap-0.5">
                            <span
                                className={cn(
                                    "dash-figure text-app-label whitespace-nowrap",
                                    late > 0 && "text-app-danger-text"
                                )}
                            >
                                {days.day(day, ledger.today)}
                            </span>
                            {subline}
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-app-body font-medium wrap-anywhere">{schedule.name}</span>
                            <span className="text-muted-foreground text-app-caption wrap-anywhere">{category}</span>
                        </span>
                        <span className="text-muted-foreground text-app-body hidden min-w-0 truncate @min-[48rem]:block">
                            {account}
                        </span>
                        <ScheduleAmount className="text-app-body justify-self-end font-medium" schedule={schedule} />
                    </CollapsibleTrigger>
                    <div className="relative z-10 hidden items-center justify-end @min-[48rem]:flex">
                        {row.due ? (
                            <Button
                                className="h-8"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    actions.log(schedule, charge);
                                }}
                                size="sm"
                                type="button"
                                variant="outline"
                            >
                                {copy.actions.logIt}
                            </Button>
                        ) : (
                            <span className="text-muted-foreground text-app-label text-end">{frequency}</span>
                        )}
                    </div>
                    <div className="relative z-10 hidden justify-end @min-[48rem]:flex">
                        <ScheduleMenu actions={actions} dueCharge={row.due ? charge : undefined} schedule={schedule} />
                    </div>
                </div>
                <CollapsibleContent
                    className="border-app-rule h-[var(--collapsible-panel-height)] overflow-hidden border-b opacity-100 transition-[height,opacity] duration-(--duration-app-slide) ease-(--ease-app-slide) data-ending-style:h-0 data-ending-style:opacity-0 data-ending-style:duration-(--duration-app-dissolve) data-ending-style:ease-(--ease-app-dissolve) data-starting-style:h-0 data-starting-style:opacity-0 [&[hidden]:not([hidden='until-found'])]:hidden"
                    id={panelId}
                >
                    <div className="min-h-0">
                        <ExpandedContent
                            actions={actions}
                            model={model}
                            onCollapse={collapse}
                            onDetails={() => onOpenDetails(rowKey, schedule)}
                            row={row}
                        />
                    </div>
                </CollapsibleContent>
            </Collapsible>
        </div>
    );
}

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
        ...document.querySelectorAll<HTMLElement>("[data-recurring-list] [data-agenda-row] [data-recurring-opener]"),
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
            const row = active.closest("[data-agenda-row]");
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

function useAgendaKeys(openKey: string | null, onCollapse: () => void, enabled: boolean) {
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
                    onCollapse();
                },
                hotkey: "Escape",
            },
        ],
        { enabled, ignoreDefaultPrevented: true }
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
    const { rows } = upcomingView(model, ledger);
    const showTimeline = tab !== "detected" || model.candidates.length === 0;
    const [expandedKey, setExpandedKey] = useState<string | null>(null);
    const [pickedKey, setPickedKey] = useState<string | null>(null);
    const keys = rows.map(ROW_KEY);
    const openKey = expandedKey !== null && keys.includes(expandedKey) ? expandedKey : null;
    const selectedMatches = search.item === undefined ? [] : rows.filter((row) => row.schedule.id === search.item);
    const pickedMatch = pickedKey === null ? undefined : selectedMatches.find((row) => ROW_KEY(row) === pickedKey);
    const firstSelected = pickedMatch ?? selectedMatches.find((row) => row.due) ?? selectedMatches[0];
    const selectedKey = firstSelected ? ROW_KEY(firstSelected) : null;
    const anySelected = selectedKey !== null || openKey !== null;

    const [entering, setEntering] = useState<ReadonlySet<string>>(() => new Set());
    const seen = useRef<ReadonlySet<string>>(new Set(keys));
    useOnChange([keys.join("\u0000")], ([joined]) => {
        const next = joined === "" ? [] : joined.split("\u0000");
        const added = next.filter((key) => !seen.current.has(key));
        seen.current = new Set(next);
        if (added.length > 0) {
            setEntering(new Set(added));
        }
    });

    useAgendaKeys(
        openKey,
        () => {
            if (openKey === null) {
                return;
            }
            setExpandedKey(null);
            document
                .querySelector<HTMLElement>(`[data-recurring-list] [data-recurring-opener="${CSS.escape(openKey)}"]`)
                ?.focus();
        },
        search.item === undefined
    );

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
    const groups = groupRows(rows, ledger.today);
    const enterIndex = new Map([...entering].map((key, index) => [key, index]));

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
                    {groups.map((group) => (
                        <section className="min-w-0" key={group.key}>
                            <GroupHeader group={group} />
                            {group.rows.map((row) => {
                                const key = ROW_KEY(row);
                                const isSelected = selectedKey === key;
                                const isOpen = openKey === key;
                                const lit = isSelected || isOpen || (!anySelected && row.charge.day === ledger.today);
                                return (
                                    <AgendaRow
                                        actions={actions}
                                        enterIndex={enterIndex.get(key)}
                                        expanded={isOpen}
                                        key={key}
                                        lit={lit}
                                        model={model}
                                        onOpenChange={toggle}
                                        onOpenDetails={details}
                                        row={row}
                                        rowKey={key}
                                        selected={isSelected}
                                    />
                                );
                            })}
                        </section>
                    ))}
                </>
            ) : null}
        </div>
    );
}
