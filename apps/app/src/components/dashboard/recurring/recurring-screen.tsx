import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { decimalsFor } from "@outlayr/money/currency";
import { useLatest, useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { useLoaderData, useNavigate } from "@tanstack/react-router";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { download } from "@/components/dashboard/download";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { carriedId, monthEvents } from "@/lib/recurring";
import type { Candidate, Charge, RecurringModel, Schedule } from "@/lib/recurring";
import {
    carrierAfter,
    confirmedCandidate,
    createdSchedule,
    deletedSchedule,
    dismissedCandidate,
    editedSchedule,
    loggedAgain,
    loggedCharge,
    pausedSchedule,
    restartedSchedule,
    resumedSchedule,
    skippedDue,
    stoppedSchedule,
} from "@/lib/recurring-writes";
import type { ScheduleDraft } from "@/lib/recurring-writes";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { csvOf } from "../transactions/model";
import { useHandler } from "../transactions/use-handler";
import { useRowsEnter } from "../use-rows-enter";
import { AllTable, allSchedules, nextDayOf } from "./all";
import { ScheduleAsk } from "./ask";
import type { AskKind } from "./ask";
import { CalendarView, calendarRows } from "./calendar";
import { useRecurringData, useRecurringWrites } from "./data";
import type { RecurringData, RecurringWrites } from "./data";
import { DateStrip } from "./date-strip";
import { CandidatePanel, CandidateReviewProvider } from "./detected";
import { ConfirmDialog, DeleteDialog, LogDialog, PauseDialog } from "./dialogs";
import { SchedulePanel } from "./drawer";
import type { ScheduleActions } from "./menu";
import { useCategoryLook, useDay, useRepeatText } from "./parts";
import { PausedBoard, pausedOrder } from "./paused";
import { LeavingRows, useDisplayedRows } from "./row-motion";
import { ScheduleForm } from "./schedule-form";
import { NEW_SCHEDULE, RECURRING_TABS, dayOf, monthOf, sortOf, tabOf } from "./search";
import type { RecurringSearch, RecurringTab, SetRecurringSearch } from "./search";
import { UpcomingTimeline, upcomingView } from "./upcoming";

type Dialogs =
    | { candidate: Candidate; kind: "confirm" }
    | { kind: AskKind; opener: HTMLElement | null; schedule: Schedule }
    | { charge: Charge; kind: "log"; schedule: Schedule }
    | { kind: "pause"; schedule: Schedule }
    | { kind: "remove"; schedule: Schedule };

const now = () => Date.now();

const subscribeOnline = (listener: () => void) => {
    window.addEventListener("online", listener);
    window.addEventListener("offline", listener);
    return () => {
        window.removeEventListener("online", listener);
        window.removeEventListener("offline", listener);
    };
};

const useOnline = () =>
    useSyncExternalStore(
        subscribeOnline,
        () => navigator.onLine,
        () => true
    );

const TAB_TRIGGER =
    "text-app-label text-muted-foreground data-active:text-app-ink hover:text-app-ink h-full flex-none gap-1.5 rounded-none border-0 bg-transparent px-0 font-medium shadow-none";
const TAB_COUNT = "text-muted-foreground text-app-caption font-mono font-normal tabular-nums";

const unique = (schedules: readonly Schedule[]) => [...new Map(schedules.map((each) => [each.id, each])).values()];

interface StepQuery {
    dayRail: boolean;
    ledger: ReturnType<typeof useDashboard>["ledger"];
    locale: string;
    model: RecurringModel;
    month: string;
    search: RecurringSearch;
    tab: RecurringTab;
}

/** Step once per schedule, following the order of the visible groups. */
function stepOrder({ dayRail, ledger, locale, model, month, search, tab }: StepQuery): readonly Schedule[] {
    if (tab === "all") {
        return allSchedules({ locale, model, search, sort: sortOf(search), today: ledger.today });
    }
    if (tab === "calendar") {
        const day = dayOf(search);
        const events = monthEvents(model, ledger, day?.slice(0, 7) ?? month);
        const { visible } = calendarRows(events, { day, locale, month, phone: dayRail, today: ledger.today });
        return unique(visible.map((event) => event.schedule));
    }
    if (tab === "paused") {
        return pausedOrder(model);
    }
    return unique(upcomingView(model, ledger).rows.map((row) => row.schedule));
}

const openerOf = (key: string) =>
    document.querySelector<HTMLElement>(
        `[data-recurring-opener="${CSS.escape(key)}"]:not([data-recurring-list] [inert] *)`
    );

const firstOpenerOf = (id: string) =>
    openerOf(id) ??
    document.querySelector<HTMLElement>(
        `[data-recurring-opener^="${CSS.escape(id)}:"]:not([data-recurring-list] [inert] *)`
    );

const sheetOrList = () =>
    document.querySelector<HTMLElement>("[data-recurring-sheet]") ??
    document.querySelector<HTMLElement>("[data-recurring-list]");

/** A menu item opener is gone by close, so fall back to the row, then the open sheet or the list. */
const askFocus = (opener: HTMLElement | null, id: string) =>
    (opener?.isConnected ? opener : null) ?? firstOpenerOf(id) ?? sheetOrList();

const focusFor = (item: string, key: string | null) =>
    (key ? openerOf(key) : null) ?? firstOpenerOf(item) ?? document.querySelector<HTMLElement>("[data-recurring-list]");

const isUpcomingTab = (tab: RecurringTab, candidates: number) =>
    tab === "upcoming" || tab === "calendar" || (tab === "detected" && candidates === 0);

function KpiCell({
    className,
    label,
    muted,
    sub,
    value,
}: {
    className?: string;
    label: ReactNode;
    muted: boolean;
    sub?: ReactNode;
    value: ReactNode;
}) {
    return (
        <div className={cn("flex min-w-0 flex-col py-3 pe-4", className)}>
            <dt className="text-app-label text-muted-foreground truncate font-medium">{label}</dt>
            <dd
                className={cn(
                    "dash-figure text-app-figure max-sm:text-app-heading block font-medium tracking-tight whitespace-nowrap",
                    muted && "text-muted-foreground"
                )}
            >
                {value}
            </dd>
            <dd className="text-muted-foreground text-app-label flex min-h-5 min-w-0 flex-wrap items-center gap-1">
                {sub}
            </dd>
        </div>
    );
}

function KpiBand({
    data,
    onPickDay,
    selectedDay,
}: {
    data: RecurringData;
    onPickDay: (day: string) => void;
    selectedDay: string;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const { kpis, model } = data;
    const muted = model.schedules.length === 0 && model.candidates.length === 0;
    const active = model.schedules.filter((schedule) => schedule.state === "active").length;
    const missed = kpis.missed > 0 ? copy.kpi.missed({ count: String(kpis.missed) }).value : null;
    const today = kpis.today > 0 ? copy.kpi.today({ count: String(kpis.today) }).value : null;
    const dueSub = [missed, today].filter((part) => part !== null).join(" · ") || copy.kpi.nothingDue.value;
    return (
        <section className="border-app-rule grid border-b @min-[48rem]:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
            <dl className="grid min-w-0 grid-cols-2">
                <KpiCell
                    label={copy.kpi.dueNow}
                    muted={muted}
                    sub={dueSub}
                    value={<RollingMoney currency={ledger.currency} value={kpis.due} />}
                />
                <KpiCell
                    className="border-app-rule border-s ps-4"
                    label={copy.kpi.perMonth}
                    muted={muted}
                    sub={copy.kpi.active({ count: String(active) }).value}
                    value={<RollingMoney currency={ledger.currency} value={kpis.perMonth} />}
                />
            </dl>
            <DateStrip model={model} onPick={onPickDay} selectedDay={selectedDay} />
        </section>
    );
}

function DetectedKpis({ data }: { data: RecurringData }) {
    const copy = useIntlayer("dashboard-recurring");
    const words = useIntlayer("dashboard-recurring-detected");
    const { ledger } = useDashboard();
    const { kpis, model } = data;
    const muted = model.schedules.length === 0 && model.candidates.length === 0;
    return (
        <section className="border-app-rule border-b">
            <dl className="grid min-w-0 grid-cols-2">
                <KpiCell
                    label={copy.kpi.detected}
                    muted={muted}
                    sub={words.review.toConfirm({ count: String(model.candidates.length) })}
                    value={<RollingMoney currency={ledger.currency} value={kpis.detected} />}
                />
                <KpiCell
                    className="border-app-rule border-s ps-4"
                    label={copy.kpi.ifConfirmed}
                    muted={muted}
                    sub={copy.kpi.perMonth}
                    value={<RollingMoney currency={ledger.currency} value={kpis.perMonth + kpis.detected} />}
                />
            </dl>
        </section>
    );
}

function OfflineLine() {
    const copy = useIntlayer("dashboard-recurring");
    return (
        <div className="border-app-rule text-app-label flex items-center gap-2.5 border-b py-2.5">
            <span aria-hidden className="bg-muted-foreground size-1.5 rounded-full" />
            {copy.offline}
        </div>
    );
}

function NothingYet({ add }: { add: ReactNode }) {
    const copy = useIntlayer("dashboard-recurring");
    const navigate = useNavigate();
    return (
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-20 text-center">
            <div
                aria-hidden
                className="border-app-rule mb-12 flex w-full max-w-[620px] flex-col gap-4 [mask-image:linear-gradient(to_bottom,black,transparent)] opacity-50"
            >
                {[0, 1, 2, 3].map((row) => (
                    <div className="border-app-rule flex items-center gap-4 border-b pb-4" key={row}>
                        <Skeleton className="bg-app-fill size-9 rounded-full" />
                        <div className="flex flex-1 flex-col gap-2">
                            <Skeleton className="bg-app-fill h-3.5 w-2/5" />
                            <Skeleton className="bg-app-fill h-3 w-1/4" />
                        </div>
                        <Skeleton className="bg-app-fill h-3.5 w-16" />
                    </div>
                ))}
            </div>
            <Empty className="gap-3 border-0 p-0">
                <EmptyHeader className="gap-2">
                    <EmptyTitle className="text-app-heading font-semibold tracking-tight">
                        {copy.empty.title}
                    </EmptyTitle>
                    <EmptyDescription className="text-app-label text-muted-foreground max-w-[380px]">
                        {copy.empty.line}
                    </EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                    {add}
                    <Button onClick={() => navigate({ to: "/settings/data" })} type="button" variant="ghost">
                        {copy.empty.import}
                    </Button>
                </EmptyContent>
            </Empty>
        </div>
    );
}

function ScreenHeader({ add, exportCsv, fresh }: { add: ReactNode; exportCsv: () => void; fresh: boolean }) {
    const copy = useIntlayer("dashboard-recurring");
    return (
        <div className="border-app-rule border-b">
            <PageBar title={copy.title}>
                {fresh ? null : (
                    <>
                        <Button className="max-sm:hidden" onClick={exportCsv} type="button" variant="outline">
                            {copy.export}
                        </Button>
                        {add}
                        <div className="sm:hidden">
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={
                                        <Button
                                            aria-label={copy.actions.more({ name: copy.title.value }).value}
                                            size="icon"
                                            type="button"
                                            variant="ghost"
                                        />
                                    }
                                >
                                    <Glyph icon={MoreHorizontalIcon} size={18} />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-40 transition-none" sideOffset={4}>
                                    <DropdownMenuItem onClick={exportCsv}>{copy.export}</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    </>
                )}
            </PageBar>
        </div>
    );
}

function ScreenKpis({
    data,
    onPickDay,
    reviewing,
    selectedDay,
    tab,
}: {
    data: RecurringData;
    onPickDay: (day: string) => void;
    reviewing: boolean;
    selectedDay: string;
    tab: RecurringTab;
}) {
    if (tab === "calendar" || tab === "all" || tab === "paused") {
        return null;
    }
    if (tab === "detected" && reviewing) {
        return <DetectedKpis data={data} />;
    }
    return <KpiBand data={data} onPickDay={onPickDay} selectedDay={selectedDay} />;
}

function ScreenTabs({
    calendarOn,
    candidates,
    monthLabel,
    setSearch,
    showToggle,
    tabValue,
    visibleTabs,
}: {
    calendarOn: boolean;
    candidates: number;
    monthLabel: ReactNode;
    setSearch: SetRecurringSearch;
    showToggle: boolean;
    tabValue: string;
    visibleTabs: readonly (typeof RECURRING_TABS)[number][];
}) {
    const copy = useIntlayer("dashboard-recurring");
    const toggle = (
        <ToggleGroup
            aria-label={copy.title.value}
            className="h-app-control rounded-app-lg w-[184px] max-sm:w-[166px]"
            onValueChange={(values) => {
                const [value] = values;
                if (value === "list") {
                    setSearch({ day: null, item: null, tab: null });
                } else if (value === "calendar") {
                    setSearch({ day: null, item: null, tab: "calendar" });
                }
            }}
            value={[calendarOn ? "calendar" : "list"]}
            variant="segmented"
        >
            <ToggleGroupItem className="text-app-label h-full px-3" value="list">
                {copy.tabs.list}
            </ToggleGroupItem>
            <ToggleGroupItem className="text-app-label h-full px-3" value="calendar">
                {copy.tabs.calendar}
            </ToggleGroupItem>
        </ToggleGroup>
    );
    return (
        <>
            <div className="border-app-rule flex min-h-11 items-center justify-between gap-2 border-b @min-[48rem]:min-h-[62px]">
                <Tabs
                    className="min-w-0 gap-0"
                    onValueChange={(value) =>
                        setSearch({
                            day: null,
                            item: null,
                            tab: value === "upcoming" ? null : String(value),
                        })
                    }
                    value={tabValue}
                >
                    <TabsList
                        aria-label={copy.title.value}
                        className="gap-4 bg-transparent p-0 group-data-horizontal/tabs:h-11 @min-[48rem]:gap-6 @min-[48rem]:group-data-horizontal/tabs:h-[61px]"
                        indicatorClassName="bg-app-ink"
                        underline="flush"
                        variant="line"
                    >
                        {visibleTabs.map((each) => (
                            <TabsTrigger className={TAB_TRIGGER} key={each} value={each}>
                                <span>{copy.tabs[each]}</span>
                                {each === "detected" ? <span className={TAB_COUNT}>{candidates}</span> : null}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
                {showToggle ? <div className="hidden @min-[48rem]:flex">{toggle}</div> : null}
            </div>
            {showToggle ? (
                <div className="border-app-rule flex min-h-[52px] items-center justify-between gap-2 border-b py-2 @min-[48rem]:hidden">
                    <span className="text-app-title font-semibold">{monthLabel}</span>
                    {toggle}
                </div>
            ) : null}
        </>
    );
}

function ScreenBody({
    actions,
    dayRail,
    kpis,
    model,
    onConfirmAll,
    onOpenCandidate,
    panelOpen,
    search,
    selectedId,
    setSearch,
    tab,
}: {
    dayRail: boolean;
    actions: ScheduleActions;
    kpis: RecurringData["kpis"];
    model: RecurringModel;
    onConfirmAll: () => void;
    onOpenCandidate: (key: string) => void;
    panelOpen: boolean;
    search: RecurringSearch;
    selectedId: string | null;
    setSearch: SetRecurringSearch;
    tab: RecurringTab;
}) {
    const { ledger } = useDashboard();
    const month = monthOf(search, ledger.today);
    const calendar = {
        actions,
        phone: dayRail,
        day: dayOf(search),
        item: selectedId,
        model,
        month,
        onDay: (day: string, nextMonth?: string) =>
            setSearch(nextMonth ? { day, month: nextMonth } : { day: search.day === day ? null : day }, {
                replace: true,
            }),
        onMonth: (next: string | null) => setSearch({ day: null, month: next }, { replace: true }),
        panelOpen,
    };
    if (tab === "calendar") {
        return <CalendarView {...calendar} />;
    }
    if (tab === "all") {
        return (
            <AllTable
                actions={actions}
                model={model}
                panelOpen={panelOpen}
                search={search}
                setSearch={setSearch}
                sort={sortOf(search)}
            />
        );
    }
    if (tab === "paused") {
        return <PausedBoard actions={actions} kpis={kpis} model={model} panelOpen={panelOpen} selected={selectedId} />;
    }
    return (
        <UpcomingTimeline
            actions={actions}
            model={model}
            onConfirmAll={onConfirmAll}
            onOpenCandidate={onOpenCandidate}
            panelOpen={panelOpen}
            search={search}
            setSearch={setSearch}
        />
    );
}

function useExport(data: RecurringData) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const repeat = useRepeatText();
    const categoryLook = useCategoryLook();
    return () => {
        const header = [
            copy.columns.name.value,
            copy.columns.repeats.value,
            copy.columns.nextDate.value,
            copy.columns.amount.value,
            copy.columns.perMonth.value,
            copy.columns.category.value,
            copy.columns.account.value,
        ];
        const rows = data.model.schedules.map((schedule) => [
            schedule.name,
            repeat.short(schedule.chain.type, schedule.chain.every),
            schedule.state === "active" ? (nextDayOf(schedule, ledger.today) ?? "") : copy.badge[schedule.state].value,
            (schedule.seed.income ? schedule.worth : -schedule.worth).toFixed(decimalsFor(ledger.currency)),
            schedule.perMonth.toFixed(2),
            categoryLook(schedule.seed.categoryId)?.name ?? "",
            schedule.seed.accountId === null
                ? ""
                : (ledger.books.accounts.find((row) => row.localId === schedule.seed.accountId)?.name ?? ""),
        ]);
        download(`${copy.exportFile.value}-${ledger.today}.csv`, csvOf([header, ...rows]));
    };
}

interface ScreenProps {
    data: RecurringData;
    search: RecurringSearch;
    setSearch: SetRecurringSearch;
    writes: RecurringWrites;
}

function ScreenDialogs({
    dialog,
    model,
    onAsked,
    onClose: onExited,
    onLogged,
    onRemoved,
    writes,
}: {
    dialog: Dialogs;
    model: RecurringModel;
    onAsked: (kind: AskKind, schedule: Schedule) => void;
    onClose: () => void;
    /** Returns what puts the panel back if the log is undone. */
    onLogged: (schedule: Schedule, charge: Charge) => () => void;
    onRemoved: (id: string) => void;
    writes: RecurringWrites;
}) {
    const { toast } = useIntlayer("dashboard-recurring");
    const wrote = useRef(false);
    const [closing, setClosing] = useState<RecurringModel | null>(null);
    const onClose = () => setClosing(model);
    const controls = { onClose, onExited, open: closing === null };
    const shown = closing ?? model;
    // A write can land under an open dialog, so it resolves against the model each render.
    const schedule =
        dialog.kind === "confirm" ? null : (shown.schedules.find((row) => row.id === dialog.schedule.id) ?? null);
    const charge = dialog.kind === "log" ? (schedule?.due.find((each) => each.at === dialog.charge.at) ?? null) : null;
    const candidate =
        dialog.kind === "confirm" ? (shown.candidates.find((row) => row.key === dialog.candidate.key) ?? null) : null;
    return (
        <>
            {dialog.kind === "pause" && schedule ? (
                <PauseDialog
                    {...controls}
                    onPause={(mode, until) => {
                        writes.run(
                            toast.paused({ name: schedule.name }).value,
                            pausedSchedule(writes.current(), schedule, mode, until, now())
                        );
                        onClose();
                    }}
                    schedule={schedule}
                />
            ) : null}
            {dialog.kind === "log" && schedule && charge ? (
                <LogDialog
                    charge={charge}
                    {...controls}
                    onLog={(override) => {
                        const current = writes.current();
                        const rows = loggedCharge(current, schedule, charge, override, now());
                        const holder = carrierAfter(current, schedule, charge, override.date);
                        writes.run(toast.logged({ name: schedule.name }).value, rows, onLogged(schedule, holder));
                        onClose();
                    }}
                    onSkip={(current) => {
                        writes.run(
                            toast.skipped({ name: current.name }).value,
                            skippedDue(writes.current(), current, now())
                        );
                        onClose();
                    }}
                    schedule={schedule}
                />
            ) : null}
            {dialog.kind === "remove" && schedule ? (
                <DeleteDialog
                    entries={(shown.history.get(schedule.id) ?? []).map((entry) => entry.id)}
                    {...controls}
                    onDelete={(also) => {
                        const entries = also ? (shown.history.get(schedule.id) ?? []).map((entry) => entry.id) : [];
                        writes.run(
                            toast.deleted({ name: schedule.name }).value,
                            deletedSchedule(writes.current(), schedule, entries, now())
                        );
                        onRemoved(schedule.id);
                        onClose();
                    }}
                    schedule={schedule}
                />
            ) : null}
            {dialog.kind === "skip" || dialog.kind === "stop" || dialog.kind === "restart" ? (
                <ScheduleAsk
                    // After a write the row moves or leaves its tab once the model catches up, so focus skips it.
                    finalFocus={() => (wrote.current ? sheetOrList() : askFocus(dialog.opener, dialog.schedule.id))}
                    kind={dialog.kind}
                    onApprove={(current) => {
                        wrote.current = true;
                        onAsked(dialog.kind, current);
                    }}
                    {...controls}
                    schedule={schedule}
                />
            ) : null}
            {dialog.kind === "confirm" && candidate ? (
                <ConfirmDialog
                    candidate={candidate}
                    {...controls}
                    onConfirm={(linkPast, changed) => {
                        writes.run(
                            toast.confirmed({ name: candidate.name }).value,
                            confirmedCandidate(writes.current(), candidate, linkPast, now(), changed)
                        );
                        onClose();
                    }}
                    onDismiss={() => {
                        writes.run(toast.dismissed({ name: candidate.name }).value, {
                            book: dismissedCandidate(candidate.key),
                            rows: [],
                        });
                        onClose();
                    }}
                />
            ) : null}
        </>
    );
}

type RecurringCopy = ReturnType<typeof useIntlayer<"dashboard-recurring">>;

function actionsOf({
    askAbout,
    live,
    navigate,
    remember,
    setDialog,
    setSearch,
    setStepDir,
    toast,
    writes,
}: {
    askAbout: (kind: AskKind, schedule: Schedule) => void;
    live: (schedule: Schedule) => Schedule | undefined;
    navigate: ReturnType<typeof useNavigate>;
    remember: (value: { item: string; key: string } | null) => void;
    setDialog: (dialog: Dialogs | null) => void;
    setSearch: SetRecurringSearch;
    setStepDir: (dir: "next" | "prev" | undefined) => void;
    toast: RecurringCopy["toast"];
    writes: RecurringWrites;
}): ScheduleActions {
    return {
        confirm: (candidate) => setDialog({ candidate, kind: "confirm" }),
        dismiss: (candidate) =>
            writes.run(toast.dismissed({ name: candidate.name }).value, {
                book: dismissedCandidate(candidate.key),
                rows: [],
            }),
        edit: (each) => {
            if (live(each)) {
                setSearch({ edit: each.id });
            }
        },
        entries: (each) => navigate({ search: { q: each.name }, to: "/transactions" }),
        log: (each, charge) => {
            const current = live(each);
            if (current) {
                setDialog({ charge, kind: "log", schedule: current });
            }
        },
        logAgain: (each) => {
            const current = live(each);
            if (current) {
                writes.run(toast.logged({ name: current.name }).value, loggedAgain(writes.current(), current, now()));
            }
        },
        open: (each, opener) => {
            if (live(each)) {
                remember({ item: each.id, key: opener ?? each.id });
                setStepDir(undefined);
                setSearch({ item: each.id });
            }
        },
        pause: (each) => {
            const current = live(each);
            if (current) {
                setDialog({ kind: "pause", schedule: current });
            }
        },
        remove: (each) => {
            const current = live(each);
            if (current) {
                setDialog({ kind: "remove", schedule: current });
            }
        },
        restart: (each) => askAbout("restart", each),
        resume: (each) => {
            const current = live(each);
            if (current) {
                writes.run(
                    toast.resumed({ name: current.name }).value,
                    resumedSchedule(writes.current(), current, now())
                );
            }
        },
        stop: (each) => askAbout("stop", each),
    };
}

export function RecurringScreen({ data, search, setSearch, writes }: ScreenProps) {
    const copy = useIntlayer("dashboard-recurring");
    const { locale } = useLocale();
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const exportCsv = useExport(data);
    const online = useOnline();
    const days = useDay();
    const [dialog, setDialog] = useState<Dialogs | null>(null);
    const addButton = useRef<HTMLButtonElement>(null);
    const stoppedInForm = useRef(false);
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    const [opened, setOpened] = useState<{ item: string; key: string } | null>(null);
    const latestSearch = useLatest(search);
    const closePanel = useHandler(() => {
        setStepDir(undefined);
        setSearch({ item: null });
    });
    const returnFocus = (item: string) => focusFor(item, opened?.item === item ? opened.key : null);
    const { model } = data;
    const tab = tabOf(search);
    const month = monthOf(search, ledger.today);
    const { toast } = copy;
    const close = () => setDialog(null);

    const byId = new Map(model.schedules.map((schedule) => [schedule.id, schedule]));
    const schedule = search.item === undefined ? null : (byId.get(search.item) ?? null);
    const editing = search.edit === undefined ? null : (byId.get(search.edit) ?? null);
    const formOpen = search.edit === NEW_SCHEDULE || editing !== null;
    const { candidates } = model;
    const picked =
        schedule === null && search.item !== undefined
            ? (candidates.find((each) => each.key === search.item) ?? null)
            : null;
    const panelOpen = schedule !== null || picked !== null;
    const clearStaleItem = (): undefined => {
        if (search.item !== undefined && !panelOpen) {
            setSearch({ item: null }, { replace: true });
        }
        return undefined;
    };
    useOnMount(clearStaleItem);
    useOnChange([search.item, panelOpen], clearStaleItem);

    const dayRail = useViewport({ below: 80 });
    const list = schedule ? stepOrder({ dayRail, ledger, locale, model, month, search, tab }) : [];
    const at = schedule ? list.findIndex((each) => each.id === schedule.id) : -1;
    let scheduleStep: ((by: 1 | -1) => void) | null = null;
    if (list.length > 1 && at !== -1) {
        scheduleStep = (by) => {
            const next = list[(at + by + list.length) % list.length];
            if (next) {
                const key = firstOpenerOf(next.id)?.dataset.recurringOpener ?? next.id;
                setOpened({ item: next.id, key });
                setStepDir(by === 1 ? "next" : "prev");
                setSearch({ item: next.id }, { replace: true });
            }
        };
    }
    const candidateAt = picked ? candidates.findIndex((each) => each.key === picked.key) : -1;
    const candidatePosition =
        candidateAt === -1 ? null : { at: String(candidateAt + 1), total: String(candidates.length) };
    let candidateStep: ((by: 1 | -1) => void) | null = null;
    if (candidates.length > 1 && candidateAt !== -1) {
        candidateStep = (by) => {
            const next = candidates[(candidateAt + by + candidates.length) % candidates.length];
            if (next) {
                setOpened({ item: next.key, key: next.key });
                setStepDir(by === 1 ? "next" : "prev");
                setSearch({ item: next.key }, { replace: true });
            }
        };
    }

    const live = (each: Schedule) => byId.get(each.id);
    const askAbout = (kind: AskKind, each: Schedule) => {
        const current = live(each);
        if (current) {
            const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setDialog({ kind, opener, schedule: current });
        }
    };
    const asked = (kind: AskKind, current: Schedule) => {
        if (kind === "skip") {
            writes.run(toast.skipped({ name: current.name }).value, skippedDue(writes.current(), current, now()));
        } else if (kind === "stop") {
            writes.run(toast.stopped({ name: current.name }).value, stoppedSchedule(current, now()));
        } else {
            writes.run(
                toast.restarted({ name: current.name }).value,
                restartedSchedule(writes.current(), current, now())
            );
        }
    };
    const actions = actionsOf({
        askAbout,
        live,
        navigate,
        remember: setOpened,
        setDialog,
        setSearch,
        setStepDir,
        toast,
        writes,
    });

    const openCandidate = (key: string) => {
        setOpened({ item: key, key });
        setStepDir(undefined);
        setSearch({ item: key });
    };

    // Logging hands the chain to the charge's successor, so an open panel follows it instead of closing.
    const follow = (target: Schedule, charge: Charge) => {
        if (search.item !== target.id) {
            return () => undefined;
        }
        const successor = carriedId(target, charge);
        setSearch({ item: successor }, { replace: true });
        return () => {
            if (latestSearch.current.item === successor) {
                setSearch({ item: target.id }, { replace: true });
            }
        };
    };

    const save = (target: Schedule | null, draft: ScheduleDraft) => {
        const name = draft.note.trim();
        if (target) {
            writes.run(toast.saved({ name }).value, editedSchedule(writes.current(), target, draft, now()));
        } else {
            writes.run(toast.added({ name }).value, createdSchedule(writes.current(), draft, now()));
        }
        setSearch({ edit: null });
    };
    const skipDue = (target: Schedule) => {
        if (live(target)?.due.length) {
            askAbout("skip", target);
        }
    };
    const confirmAll = () => {
        const current = writes.current();
        const stamp = now();
        const rows = candidates.flatMap((candidate) => confirmedCandidate(current, candidate, true, stamp));
        writes.run(toast.confirmedAll({ count: String(candidates.length) }).value, rows);
        setSearch({ item: null, tab: null });
    };
    const confirmNow = (candidate: Candidate) => {
        writes.run(
            toast.confirmed({ name: candidate.name }).value,
            confirmedCandidate(writes.current(), candidate, true, now())
        );
        setSearch({ item: null });
    };

    const { leaving, shown } = useDisplayedRows(model);
    const rowsEnter = useRowsEnter();
    const fresh = shown.schedules.length === 0 && shown.candidates.length === 0;
    const add = (
        <Button
            className="max-sm:min-h-11"
            onClick={() => setSearch({ edit: NEW_SCHEDULE })}
            ref={addButton}
            type="button"
            variant="default"
        >
            <Glyph icon={Add01Icon} size={16} />
            {copy.add}
        </Button>
    );

    const calendarOn = tab === "calendar";
    const showToggle = isUpcomingTab(tab, candidates.length);
    const tabValue = showToggle ? "upcoming" : tab;
    const visibleTabs = RECURRING_TABS.filter((each) => each !== "detected" || candidates.length > 0);
    const pickDay = (day: string) => {
        setSearch({ day, item: null, month: day.slice(0, 7), tab: "calendar" });
    };
    const activeMonth = calendarOn ? month : ledger.today.slice(0, 7);
    const bodyKey = tab === "detected" ? "upcoming" : tab;

    return (
        <main className="@container flex min-h-dvh min-w-0 flex-col px-4 pb-6 motion-safe:animate-[app-rise-in_var(--duration-app-reveal)_var(--ease-app-dissolve)_both] sm:px-6 [[skullet-loading]_&]:animate-none!">
            <ScreenHeader add={add} exportCsv={exportCsv} fresh={fresh} />
            {online ? null : <OfflineLine />}
            {fresh ? (
                <NothingYet add={add} />
            ) : (
                <>
                    <ScreenKpis
                        data={data}
                        onPickDay={pickDay}
                        reviewing={picked !== null}
                        selectedDay={dayOf(search) ?? ledger.today}
                        tab={tab}
                    />
                    <ScreenTabs
                        calendarOn={calendarOn}
                        candidates={candidates.length}
                        monthLabel={days.month(activeMonth)}
                        setSearch={setSearch}
                        showToggle={showToggle}
                        tabValue={tabValue}
                        visibleTabs={visibleTabs}
                    />
                    <div
                        className="group/rows app-swap-in flex min-w-0 flex-col [[skullet-loading]_&]:animate-none!"
                        {...rowsEnter}
                        key={bodyKey}
                    >
                        <LeavingRows value={leaving}>
                            <CandidateReviewProvider
                                value={{
                                    candidate: picked,
                                    inline: picked !== null && tab === "detected",
                                    monthlySpend: data.kpis.perMonth,
                                    onClose: closePanel,
                                    onConfirm: confirmNow,
                                    onStep: candidateStep,
                                    position: candidatePosition,
                                    returnFocus,
                                    step: stepDir,
                                }}
                            >
                                <ScreenBody
                                    dayRail={dayRail}
                                    actions={actions}
                                    kpis={data.kpis}
                                    model={shown}
                                    onConfirmAll={confirmAll}
                                    onOpenCandidate={openCandidate}
                                    panelOpen={panelOpen}
                                    search={search}
                                    selectedId={schedule?.id ?? null}
                                    setSearch={setSearch}
                                    tab={tab}
                                />
                            </CandidateReviewProvider>
                        </LeavingRows>
                    </div>
                </>
            )}
            {dialog ? (
                <ScreenDialogs
                    dialog={dialog}
                    model={model}
                    onAsked={asked}
                    onClose={close}
                    onLogged={follow}
                    onRemoved={(id) => (search.item === id ? setSearch({ item: null }) : undefined)}
                    writes={writes}
                />
            ) : null}
            <SchedulePanel
                actions={actions}
                model={model}
                onClose={closePanel}
                returnFocus={returnFocus}
                onSkip={skipDue}
                onStep={scheduleStep}
                position={at === -1 ? null : copy.drawer.position({ at: String(at + 1), total: String(list.length) })}
                schedule={schedule}
                step={stepDir}
            />
            <CandidatePanel
                actions={actions}
                candidate={picked}
                inline={tab === "detected"}
                monthlySpend={data.kpis.perMonth}
                onClose={closePanel}
                returnFocus={returnFocus}
                onConfirm={confirmNow}
                onStep={candidateStep}
                position={candidatePosition}
                step={stepDir}
            />
            <ScheduleForm
                addFocus={() => (schedule || picked || dialog ? null : addButton.current)}
                editFocus={() => {
                    const stopped = stoppedInForm.current;
                    stoppedInForm.current = false;
                    return stopped ? sheetOrList() : null;
                }}
                onClose={() => setSearch({ edit: null })}
                onSave={save}
                onStop={(target) => {
                    stoppedInForm.current = true;
                    if (live(target)?.state === "active") {
                        asked("stop", target);
                    }
                    setSearch({ edit: null });
                }}
                target={formOpen ? { key: search.edit ?? NEW_SCHEDULE, schedule: editing } : null}
            />
        </main>
    );
}

export function LiveRecurring({ search, setSearch }: Pick<ScreenProps, "search" | "setSearch">) {
    const { profileId, userId } = useLoaderData({ from: "/_account/_app" });
    const data = useRecurringData();
    const writes = useRecurringWrites();
    return (
        <RecurringScreen
            data={data}
            key={`${userId}:${profileId}`}
            search={search}
            setSearch={setSearch}
            writes={writes}
        />
    );
}
