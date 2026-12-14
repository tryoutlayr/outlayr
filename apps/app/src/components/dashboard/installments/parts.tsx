import CalendarCheckIn01Icon from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import LinkSquare02Icon from "@hugeicons/core-free-icons/LinkSquare02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { Link, useNavigate } from "@tanstack/react-router";
import { Badge } from "panelui-web/badge";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ICON_TILE } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { CATEGORY_ICONS } from "@/components/ledger/category-icons";
import { AccountTile } from "@/components/ledger/tiles";
import { MenuContent } from "@/components/ui/menu-content";
import { daysBetween } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { Progress } from "../debts/figures";
import { useInstallmentFlows } from "./flow-context";
import { isWeekly } from "./model";
import type { Cadence, InstallmentView, PlanView } from "./model";

export const BADGE = "text-app-caption! h-6 rounded-md px-2 font-medium";

/** A settled empty: title, one line and the real action. Outlines belong to the pending view only. */
export function EmptyNote({
    action,
    body,
    className = "px-4 py-8",
    title,
}: {
    action?: ReactNode;
    body?: ReactNode;
    className?: string;
    title: ReactNode;
}) {
    return (
        <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-4 ${className}`}>
            <div className="min-w-0">
                <p className="text-app-body text-foreground font-medium">{title}</p>
                {body ? <p className="text-muted-foreground text-app-label mt-1 max-w-96">{body}</p> : null}
            </div>
            {action ? <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{action}</div> : null}
        </div>
    );
}

function FactRow({ label, note, value }: { label: ReactNode; note?: ReactNode; value: ReactNode }) {
    return (
        <div className="flex min-h-10 items-center gap-3 border-b py-1.5 last:border-0">
            <span className="text-muted-foreground min-w-0 truncate">{label}</span>
            <span className="ms-auto flex min-w-0 flex-col text-end">
                <span className="dash-figure text-app-label font-medium tabular-nums">{value}</span>
                {note ? (
                    <span className="text-muted-foreground text-app-caption min-w-0 truncate leading-5">{note}</span>
                ) : null}
            </span>
        </div>
    );
}

function PaymentHistory({ view }: { view: PlanView }) {
    const { detail, v2 } = useIntlayer("dashboard-installments");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const due = useDueText();
    const payments = view.payments.toSorted((a, b) => b.day.localeCompare(a.day));
    if (payments.length === 0) {
        return null;
    }
    return (
        <details className="text-app-label mt-3 border-t">
            <summary className="cursor-pointer py-3 font-medium">{v2.paid}</summary>
            {payments.map((payment) => {
                const account =
                    payment.from === null
                        ? detail.outside.value
                        : (ledger.books.accounts.find((row) => row.localId === payment.from)?.name ?? "");
                return (
                    <div
                        className="flex items-baseline justify-between gap-3 border-b py-2 last:border-0"
                        key={payment.id}
                    >
                        <div className="min-w-0">
                            <span className="dash-figure">{due(payment.day)}</span>
                            <div className="text-muted-foreground text-app-caption wrap-anywhere">
                                {payment.sequence > 0
                                    ? v2.fromAccount({ account, count: view.count, index: payment.sequence })
                                    : account}
                            </div>
                        </div>
                        <span className="dash-figure shrink-0">{money(payment.amount, view.currency)}</span>
                    </div>
                );
            })}
        </details>
    );
}

export function PlanSummary({ view }: { view: PlanView }) {
    const { columns, detail, pay, progress, status, v2 } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const { open } = useInstallmentFlows();
    const due = useDueText();
    const { next } = view;
    const share = view.scheduled > 0 ? view.paid / view.scheduled : 0;
    let nextNote: ReactNode;
    if (next?.overdue) {
        nextNote = status.overdue;
    } else if (next) {
        nextNote = v2.nextPaymentOn({ date: due(next.day) });
    }
    return (
        <div className="px-4 pt-4 pb-4">
            <div className="flex min-w-0 items-start gap-2.5">
                <OrderTile look={view.look} />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-app-title min-w-0 font-semibold wrap-break-word">{view.name}</span>
                    <span className="text-muted-foreground text-app-caption flex min-w-0 items-center gap-1.5">
                        <AccountTile account={view.account.look} size="xs" />
                        <span className="truncate">{view.account.name}</span>
                    </span>
                </span>
            </div>
            <div className="mt-4 flex items-baseline gap-2">
                <span className="app-rise-in dash-figure text-app-figure font-semibold tabular-nums">
                    {format(view.left, view.currency)}
                </span>
                {view.overdue ? (
                    <span className="text-app-warn text-app-caption ms-auto font-medium">{status.overdue}</span>
                ) : null}
            </div>
            <div className="mt-4">
                <Progress label={columns.progress.value} share={share} />
                <p className="text-muted-foreground text-app-caption mt-1.5">
                    {progress({ count: view.count, paid: view.paidCount })}
                </p>
            </div>
            <div className="mt-3">
                <FactRow label={detail.paid} value={format(view.paid, view.currency)} />
                <FactRow label={detail.total} value={format(view.scheduled, view.currency)} />
                <FactRow
                    label={columns.next}
                    note={nextNote}
                    value={next ? format(next.remaining, view.currency) : "–"}
                />
            </div>
            <PaymentHistory view={view} />
            <div className="mt-4 flex flex-col gap-2">
                {next ? (
                    <Button
                        className="h-auto min-h-9 min-w-0 py-2 whitespace-normal"
                        onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}
                        variant="outline"
                    >
                        <span className="min-w-0">{pay.submit({ amount: format(next.remaining, view.currency) })}</span>
                    </Button>
                ) : null}
                <Button
                    className="h-auto min-h-9 min-w-0 py-2 whitespace-normal"
                    nativeButton={false}
                    render={
                        <Link
                            params={{ planId: view.id }}
                            to="/installments/$planId"
                            viewTransition={viewTransition("push-left")}
                        />
                    }
                    variant="outline"
                >
                    <Glyph icon={Invoice01Icon} className="text-muted-foreground" size={16} />
                    <span className="min-w-0">{detail.viewSchedule}</span>
                </Button>
            </div>
        </div>
    );
}

export function OrderTile({ look }: { look: PlanView["look"] }) {
    const icon = look?.icon ? CATEGORY_ICONS.get(look.icon) : undefined;
    return (
        <span className={ICON_TILE}>
            {!icon && look?.emoji ? (
                <span className="text-app-body leading-none">{look.emoji}</span>
            ) : (
                <Glyph icon={icon ?? CalendarCheckIn01Icon} size={15} />
            )}
        </span>
    );
}

export function useCadenceText() {
    const { cadence } = useIntlayer("dashboard-installments");
    return (value: Cadence | null) => {
        if (value === null) {
            return null;
        }
        if (value.kind === "monthly") {
            return cadence.monthly.value;
        }
        if (value.kind === "semimonthly") {
            return cadence.semimonthly.value;
        }
        return isWeekly(value) ? cadence.weekly.value : cadence.days({ count: value.every }).value;
    };
}

export function usePlanTerms() {
    const { plan } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    return (view: PlanView) => {
        const rest =
            view.each === null
                ? plan.mixed({ count: view.count }).value
                : plan.each({ amount: format(view.each, view.currency), count: view.count }).value;
        return view.upfront ? plan.withUpfront({ rest }).value : rest;
    };
}

export function useRowLabel() {
    const { row } = useIntlayer("dashboard-installments");
    return (view: Pick<PlanView, "count">, item: Pick<InstallmentView, "sequence">) =>
        item.sequence === 0 ? row.upfront.value : row.installment({ count: view.count, index: item.sequence }).value;
}

export function useDueText() {
    const date = useDateFormat();
    const { today } = useDashboard().ledger;
    return (day: string) => (day.slice(0, 4) === today.slice(0, 4) ? date.day(day) : date.full(day));
}

export function OverdueBadge({ children }: { children?: ReactNode }) {
    const { status } = useIntlayer("dashboard-installments");
    return (
        <Badge className={BADGE} variant="warning">
            {children ?? status.overdue}
        </Badge>
    );
}

export function RowStatus({ item, next }: { item: InstallmentView; next: boolean }) {
    const { status } = useIntlayer("dashboard-installments");
    const { today } = useDashboard().ledger;
    if (item.status === "paid") {
        return <span className="text-app-income text-app-label">{status.paid}</span>;
    }
    if (item.overdue) {
        return <span className="text-app-warn text-app-label">{status.overdue}</span>;
    }
    if (!next) {
        return (
            <span className="text-muted-foreground text-app-label">
                {item.status === "partial" ? status.partial : status.comingUp}
            </span>
        );
    }
    const days = daysBetween(today, item.day);
    let text: ReactNode = status.inDays({ count: days });
    if (days === 0) {
        text = status.today;
    } else if (days === 1) {
        text = status.tomorrow;
    }
    return <span className="text-app-label font-medium">{text}</span>;
}

export function PlanMenu({ className = "", view }: { className?: string; view: PlanView }) {
    const { fee, menu } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const { money: format } = useDisplayFormat();
    const navigate = useNavigate();
    const { next } = view;
    return (
        <Menu>
            <Menu.Trigger
                aria-label={menu.more({ name: view.name }).value}
                render={
                    <Button
                        className={`text-muted-foreground -mx-2 size-6.5 ${className}`}
                        size="icon-sm"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" alignOffset={-4} className="w-60" sideOffset={4}>
                {next ? (
                    <Menu.Item onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}>
                        <Glyph icon={Tick02Icon} size={16} />
                        {menu.pay({ amount: format(next.remaining, view.currency) })}
                    </Menu.Item>
                ) : null}
                {next ? (
                    <Menu.Item
                        onClick={() => open({ fee: true, installmentId: next.id, kind: "pay", planId: view.id })}
                    >
                        {fee.add}
                    </Menu.Item>
                ) : null}
                {next && view.left > next.remaining ? (
                    <Menu.Item onClick={() => open({ kind: "payAll", planId: view.id })}>
                        <Glyph icon={TickDouble02Icon} size={16} />
                        {menu.payAll({ amount: format(view.left, view.currency) })}
                    </Menu.Item>
                ) : null}
                <Menu.Item
                    onClick={() =>
                        navigate({
                            params: { planId: view.id },
                            to: "/installments/$planId",
                            viewTransition: viewTransition("push-left"),
                        })
                    }
                >
                    <Glyph icon={LinkSquare02Icon} size={16} />
                    {menu.open}
                </Menu.Item>
                {view.finished ? null : (
                    <>
                        <Menu.Separator />
                        <Menu.Item
                            onClick={() => open({ kind: "deletePending", planId: view.id })}
                            variant="destructive"
                        >
                            <Glyph icon={Delete02Icon} size={16} />
                            {menu.deletePending}
                        </Menu.Item>
                    </>
                )}
            </MenuContent>
        </Menu>
    );
}
