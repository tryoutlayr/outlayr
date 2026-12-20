import type { CSSProperties } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import type { PlanView } from "./model";
import { PlanMenu, useCadenceShort, useConverted, usePlanTerms } from "./parts";
import { finalDayOf } from "./plan-parts";
import { ROW_HEAD, ROW_WRAP } from "./row-style";
import { PlanTrackView } from "./tracks";

const FULL_GRID =
    "grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,0.95fr)_minmax(7rem,auto)_1.75rem] gap-x-4";
const COMPACT_GRID =
    "grid grid-cols-[minmax(0,1.25fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(7rem,auto)_1.75rem] gap-x-4";
const PHONE_GRID = "grid grid-cols-[minmax(0,1fr)_72px_6.25rem_1.75rem] items-center gap-x-2.5";

function PaidCell({ compact, view }: { compact?: boolean; view: PlanView }) {
    const { ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const partial = view.rows.find((row) => row.status === "partial");
    const progress = ui.indexOf({ index: view.paidCount, count: view.count }).value;
    const line = partial
        ? `${progress} · ${ui.partialAmount({ amount: format(partial.covered, view.currency) }).value}`
        : progress;
    return (
        <span className="flex min-w-0 flex-col gap-1.5">
            <PlanTrackView className={compact ? undefined : "max-w-[168px]"} view={view} />
            <span className="dash-figure text-muted-foreground text-app-caption min-w-0">{line}</span>
        </span>
    );
}

function NextCell({ view }: { view: PlanView }) {
    const { ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const converted = useConverted();
    if (view.finished) {
        return (
            <span className="flex min-w-0 flex-col leading-5">
                <span className="dash-figure text-app-label">{view.paidOff ? date.day(view.paidOff) : "–"}</span>
                <span className="text-muted-foreground text-app-caption">
                    {view.paidOff ? view.paidOff.slice(0, 4) : ""}
                </span>
            </span>
        );
    }
    const { next } = view;
    if (!next) {
        return <span className="text-muted-foreground text-app-label">–</span>;
    }
    const last = next.sequence > 0 && next.sequence === view.count;
    const approx = converted(next.remaining, view.currency);
    const sub = next.overdue
        ? `${date.day(next.day)} · ${ui.overdueGroup.value}`
        : [date.day(next.day), approx ?? (last ? ui.final.value : null)].filter(Boolean).join(" · ");
    return (
        <span className="flex min-w-0 flex-col leading-5">
            <span className="dash-figure text-app-label font-medium tabular-nums">
                {format(next.remaining, view.currency)}
            </span>
            <span
                className={cn(
                    "text-app-caption min-w-0 truncate",
                    next.overdue ? "text-app-warn" : "text-muted-foreground"
                )}
            >
                {sub}
            </span>
        </span>
    );
}

function LeftCell({ view }: { view: PlanView }) {
    const { ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const converted = useConverted();
    const last = finalDayOf(view);
    const sub = view.finished
        ? ui.paidAmount({ amount: format(view.paid, view.currency) }).value
        : (converted(view.left, view.currency) ?? (last ? ui.ends({ date: date.day(last) }).value : null));
    return (
        <span className="flex min-w-0 flex-col text-end leading-5">
            <span className="dash-figure text-app-label font-medium tabular-nums">
                {format(view.left, view.currency)}
            </span>
            {sub ? <span className="text-muted-foreground text-app-caption min-w-0 truncate">{sub}</span> : null}
        </span>
    );
}

function DesktopPlanRow({
    compact,
    index,
    onOpen,
    selected,
    view,
}: {
    compact: boolean;
    index: number;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    selected: boolean;
    view: PlanView;
}) {
    const { ui } = useIntlayer("dashboard-installments");
    const terms = usePlanTerms();
    const cadence = useCadenceShort();
    const { money: format } = useDisplayFormat();
    const overdue = view.overdue !== null;
    const grid = compact ? COMPACT_GRID : FULL_GRID;
    const span = compact ? "col-span-4" : "col-span-5";
    const progress = ui.indexOf({ index: view.paidCount, count: view.count }).value;
    return (
        <div
            className={cn(ROW_WRAP, "app-ins-row")}
            data-lit={selected || undefined}
            data-overdue={(!selected && overdue) || undefined}
            // SAFETY: --i is a custom property the row entry animation reads; CSSProperties does not list it.
            style={{ "--i": Math.min(index, 5) } as CSSProperties}
        >
            <div
                className={cn(grid, ROW_HEAD, "min-h-15.5 items-center px-3")}
                data-lit={selected || undefined}
                data-overdue={(!selected && overdue) || undefined}
                data-row-head
            >
                <button
                    aria-current={selected ? "true" : undefined}
                    aria-label={
                        ui.rowAria({
                            name: view.name,
                            progress,
                            amount: format(view.left, view.currency),
                        }).value
                    }
                    className={cn(
                        span,
                        "relative z-0 grid h-full cursor-pointer appearance-none grid-cols-subgrid items-center border-0 bg-transparent p-0 text-start font-[inherit] text-[inherit] outline-none"
                    )}
                    data-installments-opener={view.id}
                    data-row-main
                    onClick={(event) => onOpen(view.id, event.currentTarget)}
                    type="button"
                >
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="text-app-label min-w-0 truncate font-medium">{view.name}</span>
                        <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                            {view.account.name}
                        </span>
                    </span>
                    {compact ? null : (
                        <span className="flex min-w-0 flex-col leading-5">
                            <span className="dash-figure text-app-label min-w-0 truncate">{terms(view)}</span>
                            <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                                {cadence(view.cadence) ?? ""}
                            </span>
                        </span>
                    )}
                    <PaidCell compact={compact} view={view} />
                    <NextCell view={view} />
                    <LeftCell view={view} />
                </button>
                <span className="relative z-10 flex justify-end">
                    <PlanMenu view={view} />
                </span>
            </div>
        </div>
    );
}

function PhonePlanRow({
    index,
    onOpen,
    selected,
    view,
}: {
    index: number;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    selected: boolean;
    view: PlanView;
}) {
    const { ui, v2 } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const converted = useConverted();
    const overdue = view.overdue !== null;
    const progress = ui.indexOf({ index: view.paidCount, count: view.count }).value;
    const approx = converted(view.left, view.currency);
    let sub: string;
    if (view.finished) {
        sub = v2.paidOn({ date: view.paidOff ? date.day(view.paidOff) : "" }).value;
    } else if (view.next) {
        sub = `${date.day(view.next.day)}${view.next.overdue ? ` · ${ui.overdueGroup.value}` : ""} · ${format(view.next.remaining, view.currency)}`;
    } else {
        sub = "";
    }
    return (
        <div
            className={cn(ROW_WRAP, "app-ins-row")}
            data-lit={selected || undefined}
            data-overdue={(!selected && overdue) || undefined}
            // SAFETY: --i is a custom property the row entry animation reads; CSSProperties does not list it.
            style={{ "--i": Math.min(index, 5) } as CSSProperties}
        >
            <div
                className={cn(PHONE_GRID, ROW_HEAD, "min-h-15 px-1 py-2")}
                data-lit={selected || undefined}
                data-overdue={(!selected && overdue) || undefined}
                data-row-head
            >
                <button
                    aria-current={selected ? "true" : undefined}
                    aria-label={
                        ui.rowAria({
                            name: view.name,
                            progress,
                            amount: format(view.left, view.currency),
                        }).value
                    }
                    className="relative z-0 col-span-3 grid h-full cursor-pointer appearance-none grid-cols-subgrid items-center border-0 bg-transparent p-0 text-start font-[inherit] text-[inherit] outline-none"
                    data-installments-opener={view.id}
                    data-row-main
                    onClick={(event) => onOpen(view.id, event.currentTarget)}
                    type="button"
                >
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="text-app-label min-w-0 truncate font-medium">{view.name}</span>
                        <span
                            className={cn(
                                "text-app-caption min-w-0 text-balance",
                                overdue ? "text-app-warn" : "text-muted-foreground"
                            )}
                        >
                            {sub}
                        </span>
                    </span>
                    <span className="flex min-w-0 flex-col gap-1.5">
                        <PlanTrackView view={view} />
                        <span className="dash-figure text-muted-foreground text-app-caption min-w-0 truncate">
                            {progress}
                        </span>
                    </span>
                    <span className="flex min-w-0 flex-col text-end leading-5">
                        <span className="dash-figure text-app-label font-medium tabular-nums">
                            {format(view.left, view.currency)}
                        </span>
                        {approx ? <span className="text-muted-foreground text-app-caption">{approx}</span> : null}
                    </span>
                </button>
                <span className="relative z-10 flex justify-end">
                    <PlanMenu view={view} />
                </span>
            </div>
        </div>
    );
}

export function PlanRows({
    compact = false,
    onOpen,
    selected,
    views,
}: {
    compact?: boolean;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    selected: string | null;
    views: readonly PlanView[];
}) {
    const { columns, ui, status } = useIntlayer("dashboard-installments");
    const finished = views.length > 0 && views.every((view) => view.finished);
    const grid = compact ? COMPACT_GRID : FULL_GRID;
    return (
        <>
            <div className="@max-[39.99rem]:hidden">
                <div
                    className={cn(
                        grid,
                        "text-muted-foreground text-app-caption border-app-rule h-9 items-center border-b px-3 font-medium"
                    )}
                >
                    <span>{ui.columns.purchase}</span>
                    {compact ? null : <span>{ui.columns.terms}</span>}
                    <span>{status.paid}</span>
                    <span>{finished ? columns.paidOff : ui.columns.nextPayment}</span>
                    <span className="text-end">{columns.leftToPay}</span>
                    <span />
                </div>
                {views.map((view, index) => (
                    <DesktopPlanRow
                        compact={compact}
                        index={index}
                        key={view.id}
                        onOpen={onOpen}
                        selected={selected === view.id}
                        view={view}
                    />
                ))}
            </div>
            <div className="@min-[40rem]:hidden">
                <div
                    className={cn(
                        PHONE_GRID,
                        "text-muted-foreground text-app-caption border-app-rule h-8 border-b px-1 font-medium"
                    )}
                >
                    <span>{ui.columns.purchase}</span>
                    <span>{status.paid}</span>
                    <span className="text-end">{columns.leftToPay}</span>
                    <span />
                </div>
                {views.map((view, index) => (
                    <PhonePlanRow
                        index={index}
                        key={view.id}
                        onOpen={onOpen}
                        selected={selected === view.id}
                        view={view}
                    />
                ))}
            </div>
        </>
    );
}
