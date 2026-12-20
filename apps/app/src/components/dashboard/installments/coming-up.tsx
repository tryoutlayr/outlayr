import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import type { CSSProperties } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { inMain } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { daysBetween } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { useInstallmentFlows } from "./flow-context";
import { comingGroups } from "./model";
import type { ComingGroup, ComingRow, MonthTotal } from "./model";
import { ComingMenu, useCadenceShort, useConverted, usePlanAmountLabel } from "./parts";
import { ROW_HEAD, ROW_WRAP } from "./row-style";

function useGroupTotal() {
    const { ledger } = useDashboard();
    const { money: format } = useDisplayFormat();
    const decimals = decimalsFor(ledger.currency);
    return (rows: readonly ComingRow[]) => {
        const total = roundMoney(
            rows.reduce((sum, { plan, row }) => sum + inMain(ledger, row.remaining, plan.currency).value, 0),
            decimals
        );
        return format(total, ledger.currency);
    };
}

export function MonthHeader({
    month,
    months,
    onMonth,
    today,
    total,
}: {
    month: string;
    months: readonly MonthTotal[];
    onMonth: (key: string) => void;
    today: string;
    total: string;
}) {
    const { v2 } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    const current = month === today.slice(0, 7);
    const previous = months.findLast((each) => each.key < month);
    const next = months.find((each) => each.key > month);
    return (
        <div className="border-app-rule flex min-h-12 items-center justify-between gap-3 border-b px-1">
            <div className="flex shrink-0 items-center gap-1">
                <Button
                    aria-label={v2.previousMonth.value}
                    disabled={!previous}
                    onClick={() => previous && onMonth(previous.key)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowLeft01Icon} size={16} />
                </Button>
                <span className="text-app-label min-w-28 text-center font-medium">{date.monthYear(month)}</span>
                <Button
                    aria-label={v2.nextMonth.value}
                    disabled={!next}
                    onClick={() => next && onMonth(next.key)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowRight01Icon} size={16} />
                </Button>
                {current ? <span className="sr-only">{v2.currentMonth}</span> : null}
            </div>
            <span className="dash-figure text-app-label shrink-0 font-medium tabular-nums">{total}</span>
        </div>
    );
}

function useDueSubline(today: string) {
    const { status } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    return (item: ComingRow) => {
        if (item.row.day < today) {
            return { text: status.overdue.value, warn: true };
        }
        const days = daysBetween(today, item.row.day);
        if (days === 0) {
            return { text: status.today.value, warn: false };
        }
        if (days === 1) {
            return { text: status.tomorrow.value, warn: false };
        }
        return { text: date.weekdayShort(item.row.day), warn: false };
    };
}

function useInstallmentSubline() {
    const { ui } = useIntlayer("dashboard-installments");
    const cadence = useCadenceShort();
    const date = useDateFormat();
    const { money: format } = useDisplayFormat();
    return (item: ComingRow, phone: boolean) => {
        const { plan, row } = item;
        if (phone) {
            if (row.id !== plan.next?.id && plan.next) {
                return ui.payFirst({ date: date.day(plan.next.day) }).value;
            }
            const last = row.sequence > 0 && row.sequence === plan.count;
            if (row.status === "partial" && row.sequence > 0) {
                return `${ui.indexOf({ index: row.sequence, count: plan.count }).value} · ${ui.partialShort.value}`;
            }
            if (last) {
                return `${ui.indexOf({ index: row.sequence, count: plan.count }).value} · ${ui.final.value}`;
            }
            return null;
        }
        if (row.status === "partial") {
            return ui.paidPartial({ amount: format(row.covered, plan.currency) }).value;
        }
        if (row.id !== plan.next?.id && plan.next) {
            return ui.payFirst({ date: date.day(plan.next.day) }).value;
        }
        return cadence(plan.cadence);
    };
}

function PayButton({ item }: { item: ComingRow }) {
    const { pay } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const { plan, row } = item;
    return (
        <Button
            className="relative z-10 h-8 w-full px-2"
            onClick={() => open({ installmentId: row.id, kind: "pay", planId: plan.id })}
            size="sm"
            type="button"
            variant="outline"
        >
            {pay.submitEmpty}
        </Button>
    );
}

const DESKTOP_GRID =
    "grid items-center gap-x-3 px-2 @min-[40rem]:grid-cols-[5.2rem_minmax(0,1.2fr)_minmax(0,1.05fr)_6.25rem_7rem_4rem_2rem] @min-[40rem]:gap-x-4 @min-[40rem]:px-3";
const DESKTOP_MAIN =
    "relative z-0 col-span-5 grid h-full cursor-pointer grid-cols-subgrid items-center appearance-none border-0 bg-transparent p-0 text-start font-[inherit] text-[inherit] outline-none";
const PHONE_GRID =
    "grid min-h-15 grid-cols-[3.65rem_minmax(0,1fr)_5.75rem_3rem_1.75rem] items-center gap-x-1.5 px-1 py-1";
const PHONE_MAIN =
    "relative z-0 col-span-3 grid h-full cursor-pointer grid-cols-subgrid items-center appearance-none border-0 bg-transparent p-0 text-start font-[inherit] text-[inherit] outline-none";

function DesktopComingRow({
    index,
    item,
    onOpen,
    selected,
    today,
}: {
    index: number;
    item: ComingRow;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    selected: boolean;
    today: string;
}) {
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const converted = useConverted();
    const amountLabel = usePlanAmountLabel();
    const dueSub = useDueSubline(today);
    const installmentSub = useInstallmentSubline();
    const { ui } = useIntlayer("dashboard-installments");
    const { plan, row } = item;
    const sub = dueSub(item);
    const subline = installmentSub(item, false);
    const approx = converted(row.remaining, plan.currency);
    const next = row.id === plan.next?.id;
    return (
        <div
            className={cn(ROW_WRAP, "app-ins-row")}
            data-lit={selected || undefined}
            data-overdue={(!selected && row.overdue) || undefined}
            // SAFETY: --i is a custom property the row entry animation reads; CSSProperties does not list it.
            style={{ "--i": Math.min(index, 5) } as CSSProperties}
        >
            <div
                className={cn(DESKTOP_GRID, ROW_HEAD, "min-h-15.5")}
                data-lit={selected || undefined}
                data-overdue={(!selected && row.overdue) || undefined}
                data-row-head
            >
                <button
                    aria-current={selected ? "true" : undefined}
                    aria-label={
                        ui.rowAria({
                            name: plan.name,
                            progress: amountLabel(plan, row),
                            amount: format(row.remaining, plan.currency),
                        }).value
                    }
                    className={DESKTOP_MAIN}
                    data-installments-opener={plan.id}
                    data-row-main
                    onClick={(event) => onOpen(plan.id, event.currentTarget)}
                    type="button"
                >
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="dash-figure text-app-label">{date.day(row.day)}</span>
                        <span className={cn("text-app-caption", sub.warn ? "text-app-warn" : "text-muted-foreground")}>
                            {sub.text}
                        </span>
                    </span>
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="text-app-body min-w-0 truncate font-medium">{plan.name}</span>
                        <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                            {plan.account.name}
                        </span>
                    </span>
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="dash-figure text-app-label">{amountLabel(plan, row)}</span>
                        {subline ? (
                            <span className="text-muted-foreground text-app-caption min-w-0 truncate">{subline}</span>
                        ) : null}
                    </span>
                    <span className="dash-figure text-muted-foreground text-app-label text-end tabular-nums">
                        {format(row.leftAfter, plan.currency)}
                    </span>
                    <span className="flex min-w-0 flex-col text-end leading-5">
                        <span className="dash-figure text-app-label font-medium tabular-nums">
                            {format(row.remaining, plan.currency)}
                        </span>
                        {approx ? <span className="text-muted-foreground text-app-caption">{approx}</span> : null}
                    </span>
                </button>
                <span className="relative z-10 flex justify-end">{next ? <PayButton item={item} /> : null}</span>
                <span className="relative z-10 flex justify-end">
                    <ComingMenu item={row} view={plan} />
                </span>
            </div>
        </div>
    );
}

function PhoneComingRow({
    index,
    item,
    onOpen,
    selected,
    today,
}: {
    index: number;
    item: ComingRow;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    selected: boolean;
    today: string;
}) {
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const converted = useConverted();
    const amountLabel = usePlanAmountLabel();
    const dueSub = useDueSubline(today);
    const installmentSub = useInstallmentSubline();
    const { ui } = useIntlayer("dashboard-installments");
    const { plan, row } = item;
    const sub = dueSub(item);
    const subline = installmentSub(item, true);
    const approx = converted(row.remaining, plan.currency);
    const next = row.id === plan.next?.id;
    const progress = amountLabel(plan, row);
    return (
        <div
            className={cn(ROW_WRAP, "app-ins-row")}
            data-lit={selected || undefined}
            data-overdue={(!selected && row.overdue) || undefined}
            // SAFETY: --i is a custom property the row entry animation reads; CSSProperties does not list it.
            style={{ "--i": Math.min(index, 5) } as CSSProperties}
        >
            <div
                className={cn(PHONE_GRID, ROW_HEAD)}
                data-lit={selected || undefined}
                data-overdue={(!selected && row.overdue) || undefined}
                data-row-head
            >
                <button
                    aria-current={selected ? "true" : undefined}
                    aria-label={
                        ui.rowAria({
                            name: plan.name,
                            progress,
                            amount: format(row.remaining, plan.currency),
                        }).value
                    }
                    className={PHONE_MAIN}
                    data-installments-opener={plan.id}
                    data-row-main
                    onClick={(event) => onOpen(plan.id, event.currentTarget)}
                    type="button"
                >
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="dash-figure text-app-label">{date.day(row.day)}</span>
                        <span className={cn("text-app-caption", sub.warn ? "text-app-warn" : "text-muted-foreground")}>
                            {sub.text}
                        </span>
                    </span>
                    <span className="flex min-w-0 flex-col leading-5">
                        <span className="text-app-label min-w-0 truncate font-medium">{plan.name}</span>
                        <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                            {subline ?? progress}
                        </span>
                    </span>
                    <span className="flex min-w-0 flex-col text-end leading-5">
                        <span className="dash-figure text-app-label font-medium tabular-nums">
                            {format(row.remaining, plan.currency)}
                        </span>
                        {approx ? <span className="text-muted-foreground text-app-caption">{approx}</span> : null}
                    </span>
                </button>
                <span className="relative z-10 flex justify-end">{next ? <PayButton item={item} /> : null}</span>
                <span className="relative z-10 flex justify-end">
                    <ComingMenu item={row} view={plan} />
                </span>
            </div>
        </div>
    );
}

function GroupHeader({ group }: { group: ComingGroup }) {
    const { ui } = useIntlayer("dashboard-installments");
    const total = useGroupTotal();
    const title = group.key === "overdue" ? ui.overdueGroup : ui.comingUpGroup;
    return (
        <div className="border-app-rule text-app-label flex min-h-9 items-center justify-between gap-3 border-b px-2 py-1 font-semibold has-[+[data-lit=true]]:border-b-transparent @min-[40rem]:px-3">
            <span className="min-w-0">{title}</span>
            <span className="dash-figure shrink-0 font-medium whitespace-nowrap">{total(group.rows)}</span>
        </div>
    );
}

export function ComingUpRows({
    month,
    onOpen,
    rows,
    selected,
    today,
}: {
    month: string;
    onOpen: (planId: string, opener: HTMLButtonElement) => void;
    rows: readonly ComingRow[];
    selected: string | null;
    today: string;
}) {
    const groups = comingGroups(rows, month, today);
    const offsets = groups.map((_, index) =>
        groups.slice(0, index).reduce((count, group) => count + group.rows.length, 0)
    );
    return (
        <>
            {groups.map((group, groupIndex) => (
                <section className="min-w-0" key={group.key}>
                    <GroupHeader group={group} />
                    <div className="@max-[39.99rem]:hidden">
                        {group.rows.map((item, rowIndex) => (
                            <DesktopComingRow
                                index={(offsets[groupIndex] ?? 0) + rowIndex}
                                item={item}
                                key={item.row.id}
                                onOpen={onOpen}
                                selected={selected === item.plan.id}
                                today={today}
                            />
                        ))}
                    </div>
                    <div className="@min-[40rem]:hidden">
                        {group.rows.map((item, rowIndex) => (
                            <PhoneComingRow
                                index={(offsets[groupIndex] ?? 0) + rowIndex}
                                item={item}
                                key={item.row.id}
                                onOpen={onOpen}
                                selected={selected === item.plan.id}
                                today={today}
                            />
                        ))}
                    </div>
                </section>
            ))}
        </>
    );
}

export function ComingUpHead() {
    const { columns, ui } = useIntlayer("dashboard-installments");
    return (
        <div
            className={cn(
                DESKTOP_GRID,
                "text-muted-foreground text-app-caption border-app-rule h-9 border-b font-medium @max-[39.99rem]:hidden"
            )}
        >
            <span>{columns.due}</span>
            <span>{ui.columns.purchase}</span>
            <span>{columns.installment}</span>
            <span className="text-end">{columns.leftAfter}</span>
            <span className="text-end">{ui.columns.amountDue}</span>
            <span />
            <span />
        </div>
    );
}
