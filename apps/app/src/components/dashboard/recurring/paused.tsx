import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { staggerStyle, useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { isActive, perYearOf } from "@/lib/recurring";
import type { RecurringKpis, RecurringModel, Schedule } from "@/lib/recurring";
import { cn } from "@/lib/utils";

import { ScheduleAmount } from "./detail";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu } from "./menu";
import { useAccountName, useChargeMoney, useDay, useRepeatText } from "./parts";
import { ROW_HEAD, ROW_MAIN, ROW_WRAP } from "./row-style";
import { useEntering } from "./use-entering";

/** When a chain went quiet: the day it was paused, or its last charge once it ran out. */
export const heldSince = (model: RecurringModel, schedule: Schedule) =>
    schedule.pause?.since ?? model.history.get(schedule.id)?.at(0)?.day ?? schedule.chain.endDay ?? schedule.startDay;

const yearlyOf = (schedule: Schedule) => perYearOf(schedule.worth, schedule.chain.type, schedule.chain.every);

/** The board's order: what is held first, then what still charges by yearly cost. */
export const pausedOrder = (model: RecurringModel) => [
    ...model.schedules
        .filter((schedule) => schedule.state !== "active")
        .toSorted((a, b) => heldSince(model, b).localeCompare(heldSince(model, a))),
    ...model.schedules
        .filter((schedule) => isActive(schedule) && !schedule.seed.income && yearlyOf(schedule) > 0)
        .toSorted((a, b) => yearlyOf(b) - yearlyOf(a)),
];

function PausedKpiCell({
    className,
    label,
    muted,
    sub,
    value,
}: {
    className?: string;
    label: ReactNode;
    muted: boolean;
    sub: ReactNode;
    value: ReactNode;
}) {
    return (
        <div className={cn("flex min-w-0 flex-col py-5 pe-4 max-sm:py-4", className)}>
            <dt className="text-app-label text-muted-foreground truncate font-medium">{label}</dt>
            <dd
                className={cn(
                    "dash-figure text-app-figure max-sm:text-app-heading mt-1.5 block font-medium tracking-tight whitespace-nowrap",
                    muted && "text-muted-foreground"
                )}
            >
                {value}
            </dd>
            <dd className="text-muted-foreground text-app-label mt-1.5 flex min-h-5 min-w-0 flex-wrap items-center gap-1">
                {sub}
            </dd>
        </div>
    );
}

function PausedKpis({ kpis, model }: { kpis: RecurringKpis; model: RecurringModel }) {
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const muted = model.schedules.length === 0 && model.candidates.length === 0;
    const wouldCost = model.schedules
        .filter((schedule) => schedule.state === "paused" && !schedule.seed.income)
        .reduce((sum, schedule) => sum + perYearOf(schedule.worth, schedule.chain.type, schedule.chain.every), 0);
    return (
        <section className="border-app-rule border-b">
            <dl className="grid min-w-0 grid-cols-2">
                <PausedKpiCell
                    label={copy.kpi.pausedSaves}
                    muted={muted}
                    sub={copy.fields.perMonth}
                    value={<RollingMoney currency={ledger.currency} value={kpis.pausedSaves} />}
                />
                <PausedKpiCell
                    className="border-app-rule border-s ps-4"
                    label={copy.paused.wouldCost}
                    muted={muted}
                    sub={copy.fields.perYear}
                    value={<RollingMoney currency={ledger.currency} value={wouldCost} />}
                />
            </dl>
        </section>
    );
}

function PausedGroup({ children, count }: { children: ReactNode; count: ReactNode }) {
    return (
        <div className="text-muted-foreground border-app-rule text-app-label flex min-h-10 items-center justify-between gap-3 border-b px-2 py-1 font-medium has-[+[data-lit=true]]:border-b-transparent">
            <span className="min-w-0 wrap-anywhere">{children}</span>
            <span className="dash-figure shrink-0 font-normal">{count}</span>
        </div>
    );
}

function PausedRow({
    actions,
    children,
    enterIndex,
    schedule,
    selected,
    subline,
}: {
    actions: ScheduleActions;
    children: ReactNode;
    enterIndex?: number;
    schedule: Schedule;
    selected: boolean;
    subline: ReactNode;
}) {
    return (
        <div
            className={cn(ROW_WRAP, enterIndex !== undefined && "app-row-in")}
            data-lit={selected || undefined}
            data-paused-row
            style={enterIndex === undefined ? undefined : staggerStyle(enterIndex)}
        >
            <div
                className={cn(ROW_HEAD, "flex min-h-[60px] min-w-0 flex-wrap items-center gap-3 px-2 py-2")}
                data-lit={selected || undefined}
                data-row-head
            >
                <button
                    aria-current={selected ? "true" : undefined}
                    aria-label={schedule.name}
                    className={ROW_MAIN}
                    data-recurring-opener={schedule.id}
                    data-row-main
                    onClick={() => actions.open(schedule, schedule.id)}
                    type="button"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-app-body text-app-ink font-medium wrap-anywhere">{schedule.name}</span>
                    <span className="text-muted-foreground text-app-label wrap-anywhere">{subline}</span>
                </div>
                {children}
            </div>
        </div>
    );
}

function HeldRow({
    actions,
    enterIndex,
    model,
    schedule,
    selected,
}: {
    actions: ScheduleActions;
    enterIndex?: number;
    model: RecurringModel;
    schedule: Schedule;
    selected: boolean;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const date = useDateFormat();
    const { ledger } = useDashboard();
    const days = useDay();
    const sinceDay = heldSince(model, schedule);
    const day = (each: string) => days.day(each, ledger.today);
    let subline: ReactNode;
    if (schedule.state === "stopped") {
        subline = copy.detail.stopped({ date: date.full(sinceDay) });
    } else if (schedule.pause?.resumes) {
        subline = `${copy.paused.rowPaused({ date: day(sinceDay) }).value} · ${
            copy.paused.rowResumes({
                date: day(schedule.pause.resumes),
            }).value
        }`;
    } else {
        subline = `${copy.paused.rowPaused({ date: day(sinceDay) }).value} · ${copy.paused.whenIResume.value}`;
    }
    return (
        <PausedRow actions={actions} enterIndex={enterIndex} schedule={schedule} selected={selected} subline={subline}>
            <ScheduleAmount className="text-app-body shrink-0 font-medium whitespace-nowrap" schedule={schedule} />
            <Button
                className="relative z-10 ms-auto shrink-0"
                onClick={(event) => {
                    event.stopPropagation();
                    if (schedule.state === "paused") {
                        actions.resume(schedule);
                    } else {
                        actions.restart(schedule);
                    }
                }}
                size="sm"
                type="button"
                variant="outline"
            >
                {schedule.state === "paused" ? copy.actions.resume : copy.actions.restart}
            </Button>
            <div className="relative z-10 flex shrink-0 items-center">
                <ScheduleMenu actions={actions} schedule={schedule} />
            </div>
        </PausedRow>
    );
}

function ChargingRow({
    actions,
    enterIndex,
    schedule,
    selected,
}: {
    actions: ScheduleActions;
    enterIndex?: number;
    schedule: Schedule;
    selected: boolean;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const repeat = useRepeatText();
    const accountName = useAccountName();
    const cash = useChargeMoney();
    const subline = [repeat.short(schedule.chain.type, schedule.chain.every), accountName(schedule.seed.accountId)]
        .filter(Boolean)
        .join(" · ");
    return (
        <PausedRow actions={actions} enterIndex={enterIndex} schedule={schedule} selected={selected} subline={subline}>
            <span className="dash-figure text-app-body shrink-0 font-medium whitespace-nowrap">
                {copy.detail.perYearShort({ amount: cash.plain(yearlyOf(schedule)) }).value}
            </span>
            <Button
                className="relative z-10 ms-auto shrink-0"
                onClick={(event) => {
                    event.stopPropagation();
                    actions.pause(schedule);
                }}
                size="sm"
                type="button"
                variant="outline"
            >
                {copy.actions.pause}
            </Button>
            <div className="relative z-10 flex shrink-0 items-center">
                <ScheduleMenu actions={actions} schedule={schedule} />
            </div>
        </PausedRow>
    );
}

export function PausedBoard({
    actions,
    kpis,
    model,
    selected,
}: {
    actions: ScheduleActions;
    kpis: RecurringKpis;
    model: RecurringModel;
    selected: string | null;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const order = pausedOrder(model);
    const enterIndex = useEntering(order.map((schedule) => schedule.id));
    const held = order.filter((schedule) => schedule.state !== "active");
    const charging = order.filter((schedule) => schedule.state === "active");
    return (
        <div className="flex min-w-0 flex-col" data-recurring-list tabIndex={-1}>
            <PausedKpis kpis={kpis} model={model} />
            {held.length === 0 && charging.length === 0 ? (
                <Empty className="gap-3 border-0 p-0 py-12">
                    <EmptyHeader className="gap-2">
                        <EmptyTitle className="text-app-heading font-semibold tracking-tight">
                            {copy.paused.emptyTitle}
                        </EmptyTitle>
                        <EmptyDescription className="text-app-label text-muted-foreground max-w-[380px]">
                            {copy.paused.emptyLine}
                        </EmptyDescription>
                    </EmptyHeader>
                </Empty>
            ) : (
                <>
                    {held.length > 0 ? (
                        <section>
                            <PausedGroup count={held.length}>{copy.paused.heldHeading}</PausedGroup>
                            {held.map((schedule) => (
                                <HeldRow
                                    actions={actions}
                                    enterIndex={enterIndex.get(schedule.id)}
                                    key={schedule.id}
                                    model={model}
                                    schedule={schedule}
                                    selected={selected === schedule.id}
                                />
                            ))}
                        </section>
                    ) : null}
                    {charging.length > 0 ? (
                        <section>
                            <PausedGroup count={copy.paused.expenses({ count: charging.length })}>
                                {copy.paused.stillCharging}
                            </PausedGroup>
                            {charging.map((schedule) => (
                                <ChargingRow
                                    actions={actions}
                                    enterIndex={enterIndex.get(schedule.id)}
                                    key={schedule.id}
                                    schedule={schedule}
                                    selected={selected === schedule.id}
                                />
                            ))}
                        </section>
                    ) : null}
                </>
            )}
        </div>
    );
}
