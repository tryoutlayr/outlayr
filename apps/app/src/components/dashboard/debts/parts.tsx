import ArrowDown02Icon from "@hugeicons/core-free-icons/ArrowDown02Icon";
import ArrowUp02Icon from "@hugeicons/core-free-icons/ArrowUp02Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import CancelCircleIcon from "@hugeicons/core-free-icons/CancelCircleIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Flag02Icon from "@hugeicons/core-free-icons/Flag02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import { Link, useNavigate } from "@tanstack/react-router";
import { Badge } from "panelui-web/badge";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile } from "@/components/ledger/tiles";
import { MenuContent } from "@/components/ui/menu-content";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { useGoalMoney } from "../goals/parts";
import { Progress } from "./figures";
import { useDebtFlows } from "./flow-context";
import { askOf, debtSchedule, debtsModel, payWindow, plansOf, takesPayoffPlan } from "./model";
import type { DebtRow, DebtsModel, DueRow } from "./model";
import { removedPlans } from "./writes";

const BADGE = "text-app-caption! h-5.5 rounded-md px-2 font-medium normal-nums";

export function useDebts() {
    const { ledger, overview } = useDashboard();
    const rows = accountRows(ledger, overview);
    return { model: debtsModel(ledger, rows), rows };
}

export const peopleOf = (model: DebtsModel) => [...model.owesYou, ...model.youOwe, ...model.settled];

export const liveLine = (row: DebtRow) => (row.line?.endedOn === null ? row.line : null);

function FlowRow({
    label,
    note,
    tone = "",
    value,
}: {
    label: ReactNode;
    note: ReactNode;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <div className="flex min-h-11 items-center gap-3 border-b py-2 last:border-0">
            <span className="flex min-w-0 flex-col">
                <span className="text-app-label truncate">{label}</span>
                <span className="text-muted-foreground text-app-caption line-clamp-2 min-w-0 leading-5">{note}</span>
            </span>
            <span className={`dash-figure text-app-label ms-auto shrink-0 font-medium tabular-nums ${tone}`}>
                {value}
            </span>
        </div>
    );
}

export function MonthFlows({ rows }: { rows: readonly DueRow[] }) {
    const { ledger } = useDashboard();
    const { v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { pay, get } = payWindow(ledger, rows, ledger.today);
    const count = (value: number) => (value === 1 ? v2.paymentsOne : v2.payments({ count: value }));
    let payNote: ReactNode = pay.count === 0 ? v2.nothingDue : count(pay.count);
    if (pay.late > 0) {
        payNote = v2.paymentsLate({ amount: money(pay.late, ledger.currency), count: pay.count });
    }
    let getNote: ReactNode = get.count === 0 ? v2.nothingDue : count(get.count);
    if (get.late > 0) {
        getNote = v2.paymentsLate({ amount: money(get.late, ledger.currency), count: get.count });
    } else if (get.next) {
        getNote = v2.nextPayment({ day: date.day(get.next.day), name: get.next.name });
    }
    return (
        <section className="rounded-app-xl bg-card border px-4 py-1">
            <FlowRow
                label={v2.youPay}
                note={payNote}
                tone={pay.total === 0 ? "text-muted-foreground" : "text-app-spend"}
                value={(pay.exact ? "" : "~") + money(pay.total, ledger.currency)}
            />
            <FlowRow
                label={v2.youGet}
                note={getNote}
                tone={get.total === 0 ? "text-muted-foreground" : "text-app-income"}
                value={(get.exact ? "" : "~") + money(get.total, ledger.currency)}
            />
        </section>
    );
}

function SummaryRow({ label, note, value }: { label: ReactNode; note?: ReactNode; value: ReactNode }) {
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

export function useDebtSide(row: DebtRow) {
    const { detail, kpi, v2 } = useIntlayer("dashboard-debts");
    if (row.card) {
        return v2.card;
    }
    if (row.standing === "owesYou") {
        return kpi.owesYou;
    }
    if (row.standing === "youOwe") {
        return kpi.youOwe;
    }
    return detail.settled;
}

/** The person behind a selected row: direction, balance and the plan's next moves. */
export function PersonSummary({ item, showLink = true }: { item: DueRow; showLink?: boolean }) {
    const row = item.account;
    const { ledger } = useDashboard();
    const { actions, detail, form, kpi, pay, plan, settle, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const line = liveLine(row);
    const schedule = debtSchedule(item, ledger.today);
    const { added, repaid, since } = row.facts;
    const { currency } = row.account;
    const owesYou = row.standing === "owesYou";
    const settled = row.standing === "settled";
    const nextAmount = askOf(item);
    const settleOnly = settlesAtOnce(row);
    const [recordMove] = useMoves(row, nextAmount);
    const nextDay = schedule?.rows[0]?.day ?? null;
    const progress = schedule?.progress ?? { paid: repaid.total, start: added.total };
    const share = progress.start > 0 ? progress.paid / progress.start : 0;
    const original = row.facts.movements.findLast((movement) =>
        row.facts.side === "owesYou" ? movement.amount < 0 : movement.amount > 0
    );
    const originalDay = original?.day ?? since ?? row.lastDay;
    const side = useDebtSide(row);
    let payoffLabel: ReactNode = form.payBackBy;
    if (row.card) {
        payoffLabel = plan.payOffBy;
    } else if (owesYou) {
        payoffLabel = form.getBackBy;
    }
    let dueValue: ReactNode = "–";
    if (nextDay !== null) {
        dueValue = date.day(nextDay);
    } else if (schedule) {
        dueValue = <span className="text-app-warn">{v2.overdue}</span>;
    }
    let action: ReactNode = null;
    if (row.card) {
        action = (
            <Button
                className="mt-4 h-auto min-h-9 w-full py-2 whitespace-normal"
                nativeButton={false}
                render={
                    <Link
                        params={{ accountId: row.account.id }}
                        to="/accounts/$accountId"
                        viewTransition={viewTransition("push-left")}
                    />
                }
                variant="outline"
            >
                {actions.open}
            </Button>
        );
    } else if (!settled) {
        action = (
            <Button
                className="mt-4 h-auto min-h-9 w-full py-2 whitespace-normal"
                onClick={recordMove?.run}
                variant="outline"
            >
                {settleOnly
                    ? settle.submit({ amount: money(item.left, currency) })
                    : pay.record({ amount: money(nextAmount, currency) })}
            </Button>
        );
    }
    return (
        <div className="px-4 pt-3 pb-4">
            <div className="flex min-w-0 items-center gap-2.5">
                <PersonTile row={row} />
                <span className="flex min-w-0 flex-col">
                    <span className="text-app-title truncate font-semibold">{row.account.name}</span>
                    <span className="text-muted-foreground text-app-caption truncate">{side}</span>
                </span>
            </div>
            <div className="mt-4 flex items-baseline gap-2">
                <span className="app-rise-in dash-figure text-app-figure font-semibold tabular-nums">
                    {money(item.left, currency)}
                </span>
                <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                    {settled
                        ? plan.paidBack({ date: date.day(since ?? row.lastDay) })
                        : v2.since({ date: date.day(originalDay) })}
                </span>
            </div>
            {item.behind > 0 ? (
                <p className="text-app-warn text-app-label mt-1">
                    {kpi.behind({ amount: money(item.behind, currency) })}
                </p>
            ) : null}
            {progress.start > 0 ? (
                <div className="mt-4">
                    <Progress
                        label={detail.paidBack.value}
                        share={share}
                        tone={owesYou ? "bg-app-income" : "bg-app-tint"}
                    />
                    <p className="dash-figure text-muted-foreground text-app-caption mt-1.5">
                        {v2.paidMoney({ paid: money(progress.paid, currency), start: money(progress.start, currency) })}
                    </p>
                </div>
            ) : null}
            <div className="mt-3">
                <SummaryRow
                    label={row.facts.side === "owesYou" ? detail.lent : detail.borrowed}
                    note={date.day(originalDay)}
                    value={money(added.total, currency)}
                />
                {settled ? null : (
                    <>
                        <SummaryRow label={v2.columns.next} value={money(nextAmount, currency)} />
                        <SummaryRow label={v2.columns.due} value={dueValue} />
                        <SummaryRow
                            label={payoffLabel}
                            note={line ? v2.leftCount({ count: schedule?.rows.length ?? 0 }) : undefined}
                            value={line ? date.day(line.targetDay) : "–"}
                        />
                    </>
                )}
            </div>
            {schedule && schedule.rows.length > 0 ? (
                <details className="text-app-label mt-2 border-t">
                    <summary className="cursor-pointer py-3 font-medium">{v2.columns.schedule}</summary>
                    <div className="text-muted-foreground text-app-caption grid grid-cols-3 gap-2 text-end">
                        <span className="text-start">{v2.columns.due}</span>
                        <span>{v2.columns.next}</span>
                        <span>{v2.columns.left}</span>
                    </div>
                    {schedule.rows.map((payment, index) => (
                        <div
                            key={index}
                            className="dash-figure text-app-caption grid grid-cols-3 items-baseline gap-2 border-b py-2 text-end wrap-anywhere last:border-0"
                        >
                            <span className="text-start">
                                {payment.day ? date.day(payment.day) : null}
                                {payment.catchUp ? (
                                    <span className="text-app-warn block font-sans">{v2.catchUp}</span>
                                ) : null}
                                {!payment.day && !payment.catchUp ? (
                                    <span className="text-app-warn font-sans">{v2.overdue}</span>
                                ) : null}
                            </span>
                            <span>{money(payment.amount, currency)}</span>
                            <span className="text-muted-foreground">{money(payment.balance, currency)}</span>
                        </div>
                    ))}
                </details>
            ) : null}
            {action}
            {showLink && !row.card ? (
                <Link
                    className="text-app-label text-app-tint mt-3 flex min-h-9 items-center justify-center gap-1 font-medium hover:underline"
                    params={{ accountId: row.account.id }}
                    to="/debts/$accountId"
                    viewTransition={viewTransition("push-left")}
                >
                    {detail.movements}
                    <Glyph icon={ArrowUpRight01Icon} size={16} />
                </Link>
            ) : null}
        </div>
    );
}

export function PersonTile({ row }: { row: DebtRow }) {
    if (row.card) {
        return <AccountTile account={row.account.look} size="lg" />;
    }
    return (
        <span className="bg-app-fill text-muted-foreground text-app-micro flex size-6.5 shrink-0 items-center justify-center rounded-full font-medium">
            {row.account.name.trim().charAt(0).toLocaleUpperCase()}
        </span>
    );
}

export function BehindBadge({ amount, currency }: { amount: number; currency: string }) {
    const { kpi } = useIntlayer("dashboard-debts");
    const format = useGoalMoney();
    return (
        <Badge className={BADGE} variant="warning">
            {kpi.behind({ amount: format(amount, currency) })}
        </Badge>
    );
}

export function OnTrackBadge() {
    const { kpi } = useIntlayer("dashboard-debts");
    return (
        <Badge className={BADGE} variant="success">
            {kpi.onTrack}
        </Badge>
    );
}

export function useRemovePlan() {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const { form, plan } = useIntlayer("dashboard-debts");
    return (accountId: string) => {
        committer.commitWithUndo(removedPlans(plansOf(ledger, accountId), Date.now()), {
            failed: form.saveFailed.value,
            text: plan.removed.value,
        });
    };
}

export function PlanItems({ row }: { row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    const date = useDateFormat();
    const remove = useRemovePlan();
    if (!takesPayoffPlan(row.account)) {
        return null;
    }
    const live = liveLine(row);
    return (
        <>
            <Menu.Item onClick={() => open({ accountId: row.account.id, kind: "plan" })}>
                <Glyph icon={Flag02Icon} size={16} />
                {live ? actions.changePlan : actions.setPlan}
                {live ? (
                    <Menu.Description className="text-muted-foreground text-app-caption ms-auto tabular-nums">
                        {date.day(live.targetDay)}
                    </Menu.Description>
                ) : null}
            </Menu.Item>
            {live ? (
                <Menu.Item onClick={() => remove(row.account.id)}>
                    <Glyph icon={CancelCircleIcon} size={16} />
                    {actions.removePlan}
                </Menu.Item>
            ) : null}
        </>
    );
}

/** The two moves a person takes from where the balance sits: settle it, or add to it. */
export function useMoves(row: DebtRow, next = 0) {
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    const personId = row.account.id;
    const pay = () =>
        open({
            accountId: personId,
            amount: next > 0 ? next : undefined,
            kind: settlesAtOnce(row) ? "settle" : "pay",
        });
    switch (row.standing) {
        case "owesYou": {
            return [
                { icon: ArrowDown02Icon, label: actions.gotPaidBack, run: pay },
                {
                    icon: ArrowUp02Icon,
                    label: actions.lendMore,
                    run: () => open({ kind: "new", personId, verb: "lent" }),
                },
            ];
        }
        case "youOwe": {
            return [
                { icon: ArrowUp02Icon, label: actions.payBack, run: pay },
                {
                    icon: ArrowDown02Icon,
                    label: actions.borrowMore,
                    run: () => open({ kind: "new", personId, verb: "borrowed" }),
                },
            ];
        }
        default: {
            return [
                {
                    icon: ArrowDown02Icon,
                    label: actions.borrow,
                    run: () => open({ kind: "new", personId, verb: "borrowed" }),
                },
                { icon: ArrowUp02Icon, label: actions.lend, run: () => open({ kind: "new", personId, verb: "lent" }) },
            ];
        }
    }
}

/** A one-shot plan asks for the whole balance, so paying it is one tap. */
export const settlesAtOnce = (row: DebtRow) => {
    const line = liveLine(row);
    return line !== null && line.pace !== null && line.pace.monthsLeft === 0;
};

function PersonItems({ next, row }: { next: number; row: DebtRow }) {
    const { v2 } = useIntlayer("dashboard-debts");
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    const { money } = useDisplayFormat();
    const moves = useMoves(row, next);
    const [first, second] = moves;
    const { currency } = row.account;
    const firstLabel = (() => {
        if (row.standing === "youOwe") {
            return v2.payBackAmount({ amount: money(next, currency) });
        }
        if (row.standing === "owesYou") {
            return v2.gotPaidBackAmount({ amount: money(next, currency) });
        }
        return first?.label ?? actions.payBack;
    })();
    return (
        <>
            <Menu.Item className={row.standing === "youOwe" ? "bg-app-tint/10" : undefined} onClick={first?.run}>
                <Glyph icon={first?.icon ?? ArrowUp02Icon} size={16} />
                {firstLabel}
            </Menu.Item>
            {second ? (
                <Menu.Item onClick={second.run}>
                    <Glyph icon={second.icon} size={16} />
                    {second.label}
                </Menu.Item>
            ) : null}
            <Menu.Separator />
            <Menu.Item onClick={() => open({ accountId: row.account.id, kind: "rename" })}>
                <Glyph icon={PencilEdit02Icon} size={16} />
                {actions.rename}
            </Menu.Item>
            <PlanItems row={row} />
            <DeleteItem row={row} />
        </>
    );
}

export function DeleteItem({ row }: { row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    return (
        <>
            <Menu.Separator />
            <Menu.Item onClick={() => open({ accountId: row.account.id, kind: "delete" })} variant="destructive">
                <Glyph icon={Delete02Icon} size={16} />
                {actions.delete}
            </Menu.Item>
        </>
    );
}

export function DebtMenu({ next, row }: { next: number; row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const navigate = useNavigate();
    return (
        <Menu>
            <Menu.Trigger
                aria-label={actions.more({ name: row.account.name }).value}
                render={<Button className="text-muted-foreground -mx-2 size-6.5" size="icon-sm" variant="ghost" />}
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" alignOffset={-4} className="w-60" sideOffset={4}>
                {row.card ? (
                    <>
                        <Menu.Item
                            onClick={() =>
                                navigate({
                                    params: { accountId: row.account.id },
                                    to: "/accounts/$accountId",
                                    viewTransition: viewTransition("push-left"),
                                })
                            }
                        >
                            <Glyph icon={ArrowUpRight01Icon} size={16} />
                            {actions.open}
                        </Menu.Item>
                        <PlanItems row={row} />
                    </>
                ) : (
                    <PersonItems next={next} row={row} />
                )}
            </MenuContent>
        </Menu>
    );
}

export function DetailMenuItems({ row }: { row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    return (
        <>
            <Menu.Item onClick={() => open({ accountId: row.account.id, kind: "rename" })}>
                <Glyph icon={PencilEdit02Icon} size={16} />
                {actions.rename}
            </Menu.Item>
            <PlanItems row={row} />
            <DeleteItem row={row} />
        </>
    );
}

/** `PanelBar` draws its `more` slot bare, so the items need a trigger and content around them. */
export function DetailMenu({ row }: { row: DebtRow }) {
    const moves = useMoves(row);
    const { actions } = useIntlayer("dashboard-debts");
    const navigate = useNavigate();
    return (
        <Menu>
            <Menu.Trigger
                aria-label={actions.more({ name: row.account.name }).value}
                render={<Button className="text-muted-foreground" size="icon-sm" variant="ghost" />}
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" alignOffset={-4} className="w-60" sideOffset={4}>
                {row.card ? (
                    <>
                        <Menu.Item
                            onClick={() =>
                                navigate({
                                    params: { accountId: row.account.id },
                                    to: "/accounts/$accountId",
                                    viewTransition: viewTransition("push-left"),
                                })
                            }
                        >
                            <Glyph icon={ArrowUpRight01Icon} size={16} />
                            {actions.open}
                        </Menu.Item>
                        <PlanItems row={row} />
                    </>
                ) : (
                    <>
                        {(row.standing === "settled" ? moves : moves.slice(1)).map((move) => (
                            <Menu.Item key={move.label.value} onClick={move.run}>
                                <Glyph icon={move.icon} size={16} />
                                {move.label}
                            </Menu.Item>
                        ))}
                        <DetailMenuItems row={row} />
                    </>
                )}
            </MenuContent>
        </Menu>
    );
}
