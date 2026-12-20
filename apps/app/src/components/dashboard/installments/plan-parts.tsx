import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { Fragment } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat, titled } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { liveOrder } from "./model";
import type { InstallmentView, PlanView } from "./model";
import { RowMenu, useCadenceUnit, usePaidFrom, usePlanAmountLabel, usePlanTerms } from "./parts";
import { ROW_HEAD, ROW_WRAP } from "./row-style";
import { PlanTrackView } from "./tracks";

export function useCategoryLabel(categoryId: string | null) {
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    if (categoryId === null) {
        return null;
    }
    const category = ledger.books.categories.find((row) => row.localId === categoryId && row.deletedAt === null);
    if (!category) {
        return null;
    }
    const parent = category.parentId ? ledger.books.categories.find((row) => row.localId === category.parentId) : null;
    const name = titled(category.name ?? "", locale);
    return parent?.name ? `${titled(parent.name, locale)} / ${name}` : name;
}

export function scheduledRows(view: Pick<PlanView, "rows">) {
    return view.rows
        .filter((row) => row.sequence > 0)
        .toSorted((a, b) => a.dueAt - b.dueAt || a.sequence - b.sequence || a.id.localeCompare(b.id, "en"));
}

export function finalDayOf(view: Pick<PlanView, "rows">) {
    return scheduledRows(view).at(-1)?.day ?? null;
}

export function firstDayOf(view: Pick<PlanView, "rows">) {
    return scheduledRows(view)[0]?.day ?? null;
}

export function SectionHead({ className, right, title }: { className?: string; right?: ReactNode; title: ReactNode }) {
    return (
        <div className={cn("flex min-w-0 items-baseline justify-between gap-3 border-b pb-2.5", className)}>
            <h3 className="text-app-title min-w-0 font-semibold">{title}</h3>
            {right === undefined || right === null ? null : (
                <span className="dash-figure text-muted-foreground text-app-label shrink-0">{right}</span>
            )}
        </div>
    );
}

export interface KpiCell {
    key: string;
    label: string;
    note: string;
    tone?: string;
    value: string;
}

export function usePlanKpis(view: PlanView): KpiCell[] {
    const { columns, detail, kpi, ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const { next, overdue } = view;
    const last = finalDayOf(view);
    const cells: KpiCell[] = [
        {
            key: "left",
            label: kpi.leftToPay.value,
            note: kpi.ofTotal({ amount: format(view.scheduled, view.currency) }).value,
            tone: view.left === 0 ? "text-muted-foreground" : undefined,
            value: format(view.left, view.currency),
        },
        {
            key: "paid",
            label: kpi.paidSoFar.value,
            note: ui.completeOf({ paid: view.paidCount, count: view.count }).value,
            value: format(view.paid, view.currency),
        },
    ];
    if (view.finished) {
        const first = firstDayOf(view);
        cells.push(
            {
                key: "paidOff",
                label: columns.paidOff.value,
                note: view.paidOff ? view.paidOff.slice(0, 4) : "",
                value: view.paidOff ? date.day(view.paidOff) : "–",
            },
            {
                key: "first",
                label: ui.firstPayment.value,
                note: first ? first.slice(0, 4) : "",
                value: first ? date.day(first) : "–",
            }
        );
        return cells;
    }
    if (overdue) {
        cells.push(
            {
                key: "overdue",
                label: kpi.overdue.value,
                note: kpi.since({ date: date.day(overdue.since) }).value,
                tone: "text-app-warn",
                value: format(overdue.amount, view.currency),
            },
            {
                key: "final",
                label: detail.finalPayment.value,
                note: last ? last.slice(0, 4) : "",
                value: last ? date.day(last) : "–",
            }
        );
        return cells;
    }
    cells.push(
        {
            key: "next",
            label: ui.nextPayment.value,
            note: next ? date.day(next.day) : "",
            value: next ? format(next.remaining, view.currency) : "–",
        },
        {
            key: "final",
            label: detail.finalPayment.value,
            note: last ? last.slice(0, 4) : "",
            value: last ? date.day(last) : "–",
        }
    );
    return cells;
}

export function KpiBand({ cells }: { cells: readonly KpiCell[] }) {
    return (
        <dl className="border-app-rule grid min-w-0 grid-cols-2 gap-x-6 gap-y-4 border-b py-5 @min-[40rem]:flex @min-[40rem]:items-stretch @min-[40rem]:gap-0 @min-[40rem]:[&>*+*]:border-s @min-[40rem]:[&>*+*]:ps-6">
            {cells.map((cell) => (
                <div className="flex min-w-0 flex-1 flex-col" key={cell.key}>
                    <dt className="text-app-label text-muted-foreground font-medium">{cell.label}</dt>
                    <dd
                        className={cn(
                            "dash-figure text-app-figure mt-1 max-w-full overflow-x-auto overflow-y-hidden font-medium tracking-[-0.02em] whitespace-nowrap",
                            cell.tone
                        )}
                    >
                        {cell.value}
                    </dd>
                    <dd className="text-muted-foreground text-app-label mt-0.5 min-h-4 truncate">{cell.note}</dd>
                </div>
            ))}
        </dl>
    );
}

export function TrackHero({ view }: { view: PlanView }) {
    const { ui } = useIntlayer("dashboard-installments");
    const date = useDateFormat();
    const first = firstDayOf(view);
    const last = finalDayOf(view);
    return (
        <section className="min-w-0 py-5">
            <div className="flex min-w-0 items-baseline justify-between gap-3">
                <h2 className="text-app-title font-semibold">{ui.installmentsPaid}</h2>
                <span className="dash-figure text-app-label">
                    {ui.indexOf({ index: view.paidCount, count: view.count })}
                </span>
            </div>
            <PlanTrackView
                className="mt-3"
                label={ui.trackLabel({ paid: view.paidCount, count: view.count })}
                view={view}
            />
            <div className="text-muted-foreground text-app-caption mt-2 flex justify-between gap-3">
                <span className="dash-figure">{first ? date.day(first) : "–"}</span>
                <span className="dash-figure">{last ? date.day(last) : "–"}</span>
            </div>
        </section>
    );
}

export function FactRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            <dt className="text-muted-foreground min-w-0 wrap-anywhere">{label}</dt>
            <dd className="flex min-w-0 shrink-0 items-center justify-end gap-2 font-medium whitespace-nowrap">
                {children}
            </dd>
        </div>
    );
}

export function PurchaseFacts({ view }: { view: PlanView }) {
    const { columns, detail, fee, ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const terms = usePlanTerms();
    const cadence = useCadenceUnit();
    const category = useCategoryLabel(view.categoryId);
    const feeTotal = roundMoney(
        view.rows.reduce((sum, row) => sum + row.fee, 0),
        decimalsFor(view.currency)
    );
    const every = cadence(view.cadence);
    return (
        <section className="min-w-0">
            <SectionHead right={view.purchaseDay ? date.full(view.purchaseDay) : null} title={ui.columns.purchase} />
            <dl className="mt-1 flex flex-col">
                <FactRow label={columns.account}>{view.account.name}</FactRow>
                <FactRow label={detail.category}>{category ?? "–"}</FactRow>
                <FactRow label={columns.plan}>
                    <span className="dash-figure">{terms(view)}</span>
                </FactRow>
                {every ? <FactRow label={ui.every}>{every}</FactRow> : null}
                <FactRow label={columns.price}>
                    <span className="dash-figure">{format(view.price, view.currency)}</span>
                </FactRow>
                {feeTotal > 0 ? (
                    <FactRow label={fee.label}>
                        <span className="dash-figure">{format(feeTotal, view.currency)}</span>
                    </FactRow>
                ) : null}
            </dl>
        </section>
    );
}

export function PaymentHistory({ view }: { view: PlanView }) {
    const { detail, ui } = useIntlayer("dashboard-installments");
    const { ledger } = useDashboard();
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const payments = view.payments.toSorted(
        (a, b) => b.day.localeCompare(a.day, "en") || b.id.localeCompare(a.id, "en")
    );
    if (payments.length === 0) {
        return null;
    }
    const accountOf = (payment: PlanView["payments"][number]) =>
        payment.from === null
            ? detail.outside.value
            : (ledger.books.accounts.find((row) => row.localId === payment.from)?.name ?? "");
    return (
        <section className="mt-8 min-w-0">
            <SectionHead right={format(view.paid, view.currency)} title={ui.payments} />
            <dl className="mt-1 flex flex-col">
                {payments.map((payment) => (
                    <FactRow key={payment.id} label={`${date.day(payment.day)} · ${accountOf(payment)}`}>
                        <span className="dash-figure">{format(payment.amount, view.currency)}</span>
                    </FactRow>
                ))}
            </dl>
        </section>
    );
}

function useRowStatus() {
    const { detail, status, ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const paidFrom = usePaidFrom();
    return (view: PlanView, item: InstallmentView, last: boolean) => {
        if (item.status === "paid") {
            return { label: status.paid.value, sub: paidFrom(item), tone: "text-app-ink" };
        }
        if (item.overdue) {
            if (item.status === "partial") {
                return {
                    label: ui.partialOverdue.value,
                    sub: ui.paidPartial({ amount: format(item.covered, view.currency) }).value,
                    tone: "text-app-warn",
                };
            }
            return { label: status.overdue.value, sub: null, tone: "text-app-warn" };
        }
        if (item.id === view.next?.id) {
            return { label: detail.next.value, sub: null, tone: "text-app-ink" };
        }
        if (last) {
            return { label: ui.final.value, sub: null, tone: "text-app-ink" };
        }
        return { label: ui.upcoming.value, sub: null, tone: "text-app-ink" };
    };
}

function StatusSub({ value }: { value: string | null }) {
    if (value === null) {
        return null;
    }
    return <span className="text-muted-foreground text-app-caption min-w-0 truncate">{value}</span>;
}

const PAGE_GRID =
    "grid items-center gap-x-3 px-2 @max-[39.99rem]:grid-cols-[4.4rem_minmax(0,1fr)_auto_auto_1.75rem] @min-[40rem]:grid-cols-[5.2rem_minmax(0,1.05fr)_minmax(0,0.95fr)_minmax(5.5rem,auto)_minmax(5.5rem,auto)_1.75rem] @min-[40rem]:gap-x-4 @min-[40rem]:px-3";
const SHEET_GRID = "grid grid-cols-[4.2rem_minmax(0,1fr)_auto_1.75rem] items-center gap-x-3 px-1";

function LateFeeRow({
    item,
    view,
    grid,
    sheet,
}: {
    item: InstallmentView;
    view: PlanView;
    grid: string;
    sheet: boolean;
}) {
    const { fee } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const label = usePlanAmountLabel();
    if (item.fee <= 0) {
        return null;
    }
    return (
        <div className={ROW_WRAP}>
            <div className={cn(grid, ROW_HEAD, sheet ? "min-h-13" : "min-h-13 @min-[40rem]:min-h-14")} data-row-head>
                <span className="flex min-w-0 flex-col leading-5">
                    <span className="dash-figure text-app-label">{date.day(item.day)}</span>
                    {sheet ? null : (
                        <span className="text-muted-foreground text-app-caption">{item.day.slice(0, 4)}</span>
                    )}
                </span>
                <span className="text-muted-foreground text-app-label min-w-0 truncate">{fee.label}</span>
                {sheet ? (
                    <>
                        <span className="dash-figure text-app-label text-end tabular-nums">
                            {format(item.leftAfter, view.currency)}
                        </span>
                        <span />
                    </>
                ) : (
                    <>
                        <span className="text-muted-foreground text-app-label min-w-0 truncate">
                            {label(view, item)}
                        </span>
                        <span className="dash-figure text-app-label text-end tabular-nums">
                            {format(item.fee, view.currency)}
                        </span>
                        <span className="dash-figure text-app-label text-end tabular-nums">
                            {format(item.leftAfter, view.currency)}
                        </span>
                        <span />
                    </>
                )}
            </div>
        </div>
    );
}

export function ScheduleList({ view, variant = "page" }: { view: PlanView; variant?: "page" | "sheet" }) {
    const { columns } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const statusOf = useRowStatus();
    const label = usePlanAmountLabel();
    const decimals = decimalsFor(view.currency);
    const live = liveOrder(view);
    const rows = view.rows.toSorted(
        (a, b) => a.dueAt - b.dueAt || a.sequence - b.sequence || a.id.localeCompare(b.id, "en")
    );
    const sheet = variant === "sheet";
    const grid = sheet ? SHEET_GRID : PAGE_GRID;
    const rowHeight = sheet ? "min-h-13" : "min-h-14 @min-[40rem]:min-h-15.5";
    const leftAfterOf = (item: InstallmentView) => roundMoney(item.leftAfter + item.fee, decimals);
    return (
        <div className="min-w-0">
            {sheet ? null : (
                <div
                    className={cn(
                        grid,
                        "text-muted-foreground text-app-caption border-app-rule h-9 border-b font-medium"
                    )}
                >
                    <span>{columns.due}</span>
                    <span>{columns.status}</span>
                    <span className="@max-[39.99rem]:hidden">{columns.installment}</span>
                    <span className="text-end">{columns.amount}</span>
                    <span className="text-end">{columns.leftAfter}</span>
                    <span />
                </div>
            )}
            {rows.map((item) => {
                const order = live.get(item.id);
                const status = statusOf(view, item, order?.last ?? false);
                return (
                    <Fragment key={item.id}>
                        <div className={ROW_WRAP} data-overdue={item.overdue || undefined}>
                            <div
                                className={cn(grid, ROW_HEAD, rowHeight)}
                                data-overdue={item.overdue || undefined}
                                data-row-head
                            >
                                <span className="flex min-w-0 flex-col leading-5">
                                    <span className="dash-figure text-app-label">{date.day(item.day)}</span>
                                    {sheet ? null : (
                                        <span className="text-muted-foreground text-app-caption">
                                            {item.day.slice(0, 4)}
                                        </span>
                                    )}
                                </span>
                                <span className="flex min-w-0 flex-col leading-5">
                                    <span className={cn("text-app-label min-w-0 truncate", status.tone)}>
                                        {status.label}
                                    </span>
                                    {sheet ? null : <StatusSub value={status.sub} />}
                                </span>
                                {sheet ? null : (
                                    <>
                                        <span className="text-app-label min-w-0 truncate @max-[39.99rem]:hidden">
                                            {label(view, item)}
                                        </span>
                                        <span className="dash-figure text-app-label text-end tabular-nums">
                                            {format(item.amount, view.currency)}
                                        </span>
                                    </>
                                )}
                                <span className="dash-figure text-app-label text-end tabular-nums">
                                    {format(leftAfterOf(item), view.currency)}
                                </span>
                                <span className="relative z-10 flex justify-end">
                                    <RowMenu item={item} view={view} />
                                </span>
                            </div>
                        </div>
                        <LateFeeRow grid={grid} item={item} sheet={sheet} view={view} />
                    </Fragment>
                );
            })}
        </div>
    );
}
