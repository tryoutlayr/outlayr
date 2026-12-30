import { useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import type { TrackSegment } from "../installments/model";
import { Track } from "../installments/tracks";
import { condensedSchedule, dayKey } from "./purchase-schedule-math";
import type { DueLine } from "./purchase-schedule-math";

interface PurchasePlan {
    ahead: readonly { amount: number; dueDate: Date; sequence: number }[];
    paidBefore: number;
    paidNow: number;
    schedule: readonly { amount: number; dueDate: Date; sequence: number }[] | null;
    total: number;
}

interface RowData {
    dueDay: string | null;
    final: boolean;
    key: string;
    kind: "paid" | "due";
    left: number | null;
    order: number;
    payment: number | null;
    placeholder: boolean;
}

interface MoreItem {
    amount: number;
    count: number;
    equal: boolean;
    key: "more";
    kind: "more";
}

function dueRow(line: DueLine, lastSequence: number | null): RowData {
    return {
        dueDay: line.dueDay,
        final: line.sequence === lastSequence,
        key: `due-${line.sequence}`,
        kind: "due",
        left: line.leftAfter,
        order: line.sequence,
        payment: line.amount,
        placeholder: false,
    };
}

function placeholderRow(day: string, index: number): RowData {
    return {
        dueDay: day,
        final: false,
        key: `due-${index + 1}`,
        kind: "due",
        left: null,
        order: index + 1,
        payment: null,
        placeholder: true,
    };
}

export function PurchaseSchedule({
    count,
    currency,
    empty,
    paidLabel,
    placeholderDays,
    plan,
    price,
}: {
    count: number;
    currency: string;
    empty: boolean;
    paidLabel?: string;
    placeholderDays: readonly string[];
    plan: PurchasePlan;
    price: number;
}) {
    const copy = useIntlayer("dashboard-purchase");
    const accounts = useIntlayer("dashboard-accounts");
    const installments = useIntlayer("dashboard-installments");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const timers = useTimers();
    const ahead = plan.ahead.map((row) => ({
        amount: row.amount,
        dueDay: dayKey(row.dueDate),
        sequence: row.sequence,
    }));
    const view = condensedSchedule({
        ahead,
        currency,
        paidNow: plan.paidNow,
        price,
        total: plan.total,
    });
    const lastSequence = plan.ahead.at(-1)?.sequence ?? null;
    const head = empty ? [] : view.head.map((line) => dueRow(line, lastSequence));
    const tail = empty ? [] : view.tail.map((line) => dueRow(line, lastSequence));
    const more: MoreItem | null =
        !empty && view.more
            ? {
                  amount: view.more.amount,
                  count: view.more.count,
                  equal: view.more.equal,
                  key: "more",
                  kind: "more",
              }
            : null;
    const placeholderRows = empty ? placeholderDays.map((day, index) => placeholderRow(day, index)) : [];
    const shownDue = empty ? placeholderRows : [...head, ...tail];
    const signature = shownDue
        .map((row) => `${row.key}:${row.dueDay}:${row.payment}:${row.left}:${row.final}`)
        .join("|");
    const rowsRef = useRef(shownDue);
    const [leaving, setLeaving] = useState<RowData[]>([]);
    useOnChange([signature], () => {
        const before = rowsRef.current;
        rowsRef.current = shownDue;
        const active = new Set(shownDue.map((row) => row.key));
        const removed = before.filter((row) => !active.has(row.key));
        if (removed.length === 0) {
            setLeaving((last) => (last.length === 0 ? last : []));
            return;
        }
        setLeaving(removed);
        return timers.after(120, () => setLeaving([]));
    });
    const paidRow: RowData | null =
        !empty && view.paid
            ? {
                  dueDay: null,
                  final: false,
                  key: "paid",
                  kind: "paid",
                  left: view.paid.left,
                  order: -1,
                  payment: view.paid.payment,
                  placeholder: false,
              }
            : null;
    const activeKeys = new Set([...(paidRow ? [paidRow.key] : []), ...shownDue.map((row) => row.key), "more"]);
    const leavingRows = leaving.filter((row) => !activeKeys.has(row.key));
    const dueItems: (RowData | MoreItem)[] = [];
    if (empty) {
        dueItems.push(...placeholderRows);
    } else if (more) {
        dueItems.push(...head, more, ...tail);
    } else {
        dueItems.push(...head);
    }
    for (const row of leavingRows) {
        const index = dueItems.findIndex((item) => item.kind === "due" && item.order > row.order);
        if (index === -1) {
            dueItems.push(row);
        } else {
            dueItems.splice(index, 0, row);
        }
    }
    const leavingKeys = new Set(leavingRows.map((row) => row.key));
    const compact = !empty && more !== null;

    const schedule = empty ? null : plan.schedule;
    let segments: TrackSegment[];
    let widths: number[];
    if (empty || !schedule || schedule.length === 0) {
        const countSegments = Math.max(1, count);
        segments = Array.from({ length: countSegments }, (_, index) => ({
            fill: 0,
            id: `empty-${index}`,
            overdue: false,
            sequence: index + 1,
        }));
        widths = segments.map(() => 1);
    } else {
        segments = schedule.map((row) => ({
            fill: row.sequence === 0 || row.sequence <= plan.paidBefore ? 1 : 0,
            id: `seq-${row.sequence}`,
            overdue: false,
            sequence: row.sequence,
        }));
        widths = schedule.map((row) => row.amount);
    }
    const columns = widths.map((width) => `${Math.max(width, 0.0001)}fr`).join(" ");
    // SAFETY: --purchase-track-columns is the custom property the track's grid template reads.
    const trackStyle = { "--purchase-track-columns": columns } as CSSProperties;

    const rowClass = (leavingRow: boolean) =>
        cn(
            "app-purchase-row border-app-rule grid grid-cols-3 items-center border-b text-right last:border-b-0",
            compact ? "h-8 max-sm:h-[29px]" : "h-9.5 max-sm:h-8.5",
            leavingRow && "app-purchase-row-out"
        );
    const cell = "font-mono text-app-label tabular-nums";
    const renderDue = (row: RowData) => (
        <div className={rowClass(leavingKeys.has(row.key))} key={row.key}>
            <span
                className={cn(
                    cell,
                    "text-left",
                    row.dueDay !== null && row.dueDay < ledger.today ? "text-app-warn" : "text-app-ink",
                    row.kind === "paid" && "font-sans"
                )}
            >
                {row.kind === "paid" ? (paidLabel ?? accounts.purchase.paidNow) : date.day(row.dueDay ?? "")}
            </span>
            <span
                className={cn(
                    cell,
                    "font-medium",
                    row.final && "font-semibold",
                    row.placeholder ? "text-app-muted" : "text-app-ink"
                )}
            >
                {row.placeholder ? "···" : money(row.payment ?? 0, currency)}
            </span>
            <span className={cn(cell, "text-app-muted")}>
                {row.placeholder ? "···" : money(row.left ?? 0, currency)}
            </span>
        </div>
    );

    return (
        <div className="flex min-w-0 flex-col">
            <div className="text-app-label text-app-ink grid grid-cols-3 items-center text-right font-medium">
                <span className="text-left">{accounts.purchase.due}</span>
                <span>{copy.payment}</span>
                <span>{installments.columns.leftToPay}</span>
            </div>
            <div className="mt-2.5 mb-1" style={trackStyle}>
                <Track
                    className={cn(
                        "app-purchase-track grid [grid-template-columns:var(--purchase-track-columns)] [&>span]:h-1.5",
                        empty
                            ? "[&>span]:border-app-strong [&>span]:border [&>span]:border-dashed [&>span]:bg-transparent"
                            : "[&>span]:bg-app-strong"
                    )}
                    segments={segments}
                />
            </div>
            <div className="flex min-w-0 flex-col">
                {paidRow ? renderDue(paidRow) : null}
                {dueItems.map((item) =>
                    item.kind === "more" ? (
                        <div
                            className="app-purchase-row border-app-rule text-muted-foreground text-app-caption flex h-[30px] items-center justify-center border-b last:border-b-0"
                            key={item.key}
                        >
                            {item.equal
                                ? copy.moreEqual({ amount: money(item.amount, currency), count: String(item.count) })
                                : copy.moreMixed({ amount: money(item.amount, currency), count: String(item.count) })}
                        </div>
                    ) : (
                        renderDue(item)
                    )
                )}
            </div>
            {!empty && view.below > 0 ? (
                <div className="border-app-rule text-app-body text-app-ink mt-0 flex items-center justify-between gap-3 border-t pt-3 font-medium">
                    <span>{copy.planBelow({ amount: money(view.below, currency) })}</span>
                    <span className="dash-figure text-app-body font-mono tabular-nums">
                        {money(plan.total, currency)}
                    </span>
                </div>
            ) : null}
        </div>
    );
}
