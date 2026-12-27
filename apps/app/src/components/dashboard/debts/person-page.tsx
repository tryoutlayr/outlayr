import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { daysBetween } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { reflow } from "@/lib/reflow";
import { cn } from "@/lib/utils";

import { ChangingMoney } from "../changing-money";
import { Progress } from "./figures";
import { useDebtFlows } from "./flow-context";
import { askOf, debtSchedule, dueRows } from "./model";
import type { DebtRow, DueRow, MovementKind, PlanLine, ScheduleRow } from "./model";
import {
    DetailMenu,
    liveLine,
    movementAccountName,
    MovementNote,
    originOf,
    peopleOf,
    settlesAtOnce,
    useDebts,
    useMoves,
    usePlanFigure,
} from "./parts";

const COLS_DESKTOP = "grid-cols-[92px_minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]";
const COLS_PHONE = "grid-cols-[54px_minmax(0,1fr)_82px_78px]";

function NotFound() {
    const { back, detail, title } = useIntlayer("dashboard-debts");
    return (
        <main className="@container min-h-dvh min-w-0 px-3.5 pb-5 sm:px-6 sm:pb-6">
            <div className="border-app-rule border-b">
                <div className="flex min-h-16 items-center py-3">
                    <h1 className="text-app-heading truncate font-semibold">{title}</h1>
                </div>
            </div>
            <Empty className="gap-4 border-0 p-0 pt-20">
                <EmptyHeader className="gap-2">
                    <EmptyTitle className="text-app-title font-semibold tracking-tight">{detail.notFound}</EmptyTitle>
                </EmptyHeader>
                <EmptyContent className="w-auto max-w-none">
                    <Button
                        nativeButton={false}
                        render={<Link to="/debts" viewTransition={viewTransition("push-left", { back: true })} />}
                        variant="outline"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={15} />
                        {back}
                    </Button>
                </EmptyContent>
            </Empty>
        </main>
    );
}

function PersonBar({ item, row }: { item: DueRow; row: DebtRow }) {
    const { actions, pay, settle, title, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const { open } = useDebtFlows();
    const moves = useMoves(row, askOf(item));
    const settled = row.standing === "settled";
    const { currency } = row.account;
    const next = askOf(item);
    const partial = !settled && next < item.left;
    const full = settlesAtOnce(row);
    const payNow = () =>
        open({
            accountId: row.account.id,
            amount: next,
            kind: full ? "settle" : "pay",
        });
    let payLabel: ReactNode = v2.gotPaidBackAmount({ amount: money(next, currency) });
    if (row.standing !== "owesYou") {
        payLabel = pay.submit({ amount: money(next, currency) });
    }
    return (
        <div className="border-app-rule flex min-h-16 flex-wrap items-center gap-x-2 gap-y-1 border-b py-3">
            <Button
                aria-label={title.value}
                className="text-muted-foreground -ms-2 size-8 max-sm:size-11"
                nativeButton={false}
                render={<Link to="/debts" viewTransition={viewTransition("push-left", { back: true })} />}
                size="icon-sm"
                variant="ghost"
            >
                <Glyph icon={ArrowLeft01Icon} size={17} />
            </Button>
            <Link
                className="text-muted-foreground text-app-body hover:text-foreground max-sm:hidden"
                to="/debts"
                viewTransition={viewTransition("push-left", { back: true })}
            >
                {title}
            </Link>
            <span aria-hidden className="text-muted-foreground text-app-body max-sm:hidden">
                /
            </span>
            <h1 className="text-app-title min-w-0 flex-1 truncate font-semibold">{row.account.name}</h1>
            <div className="flex shrink-0 items-center gap-2">
                {settled ? (
                    <Button onClick={moves[0]?.run} type="button" variant="outline">
                        {moves[0]?.label ?? actions.borrow}
                    </Button>
                ) : (
                    <>
                        {partial ? (
                            <Button
                                className="max-sm:hidden"
                                onClick={() => open({ accountId: row.account.id, kind: "settle" })}
                                type="button"
                                variant="outline"
                            >
                                {settle.submit({ amount: money(item.left, currency) })}
                            </Button>
                        ) : null}
                        <Button onClick={payNow} type="button" variant="default">
                            {payLabel}
                        </Button>
                    </>
                )}
                <DetailMenu moves={!settled} row={row} />
            </div>
        </div>
    );
}

function PersonKpis({ item, row }: { item: DueRow; row: DebtRow }) {
    const { detail, kpi, kinds, page, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const origin = originOf(row);
    const { added, repaid, since } = row.facts;
    const { currency } = row.account;
    const settled = row.standing === "settled";
    const live = liveLine(row);
    const schedule = live === null ? null : debtSchedule(item, ledger.today);
    const originalDay = origin?.day ?? since ?? row.lastDay;
    let firstKind: MovementKind = origin?.kind ?? "borrowed";
    if (origin?.kind === undefined && row.facts.side === "owesYou") {
        firstKind = "lent";
    }
    let balanceLabel: ReactNode = detail.settled;
    if (row.standing === "owesYou") {
        balanceLabel = kpi.owesYou;
    } else if (row.standing === "youOwe") {
        balanceLabel = kpi.youOwe;
    }
    const start = schedule?.progress?.start ?? added.total;
    const leftShare = start > 0 ? Math.max(0, Math.min(1, item.left / start)) : 0;
    let thirdNote: ReactNode = "";
    if (settled) {
        if (since !== null && since !== undefined) {
            thirdNote = date.day(since);
        }
    } else if (Math.abs(item.left) >= 1e-9) {
        thirdNote = page.leftPercent({ percent: String(Math.round(leftShare * 100)) });
    }
    let paidNote: ReactNode = v2.payments({ count: String(repaid.count) });
    if (repaid.count === 1) {
        paidNote = v2.paymentsOne;
    }
    let nextValue: ReactNode = kpi.none;
    let nextNote: ReactNode = v2.noPlan;
    if (settled) {
        nextNote = detail.settled;
    }
    if (!settled && schedule !== null) {
        const [payment] = schedule.rows;
        if (payment !== undefined) {
            nextValue = <ChangingMoney currency={currency} value={payment.amount} />;
            nextNote = payment.day === null ? v2.late : date.day(payment.day);
        }
    }
    const cells: { label: ReactNode; note: ReactNode; value: ReactNode }[] = [
        {
            label: kinds[firstKind],
            note: date.full(originalDay),
            value: <ChangingMoney currency={currency} value={added.total} />,
        },
        {
            label: detail.paidBack,
            note: paidNote,
            value: <ChangingMoney currency={currency} value={repaid.total} />,
        },
        {
            label: balanceLabel,
            note: thirdNote,
            value: <ChangingMoney currency={currency} value={item.left} />,
        },
        {
            label: page.nextPayment,
            note: nextNote,
            value: nextValue,
        },
    ];
    return (
        <dl className="border-app-rule grid grid-cols-2 border-b @min-[44rem]:grid-cols-4">
            {cells.map((cell, index) => (
                <div
                    className={cn(
                        "flex min-w-0 flex-col py-4 @min-[44rem]:py-[19px]",
                        index > 0 && "@min-[44rem]:border-app-rule @min-[44rem]:border-s @min-[44rem]:ps-6",
                        index < 3 && "@min-[44rem]:pe-6",
                        index % 2 === 1 && "@max-[39rem]:border-app-rule @max-[39rem]:border-s @max-[39rem]:ps-3.5",
                        index % 2 === 0 && "@max-[39rem]:pe-3.5"
                    )}
                    key={index}
                >
                    <dt className="text-app-label text-muted-foreground truncate">{cell.label}</dt>
                    <dd className="dash-figure text-app-figure @max-[40rem]:text-app-heading my-0.5 block font-semibold tracking-[-0.04em] whitespace-nowrap tabular-nums">
                        {cell.value}
                    </dd>
                    <dd className="text-muted-foreground text-app-caption hidden @min-[40rem]:block">{cell.note}</dd>
                </div>
            ))}
        </dl>
    );
}

function MovementTable({ accounts, row }: { accounts: readonly AccountRow[]; row: DebtRow }) {
    const { columns, detail, kpi, kinds, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { currency } = row.account;
    return (
        <div className="mt-2 min-w-0">
            <div
                className={cn(
                    "text-muted-foreground text-app-caption hidden min-h-[42px] items-center gap-x-2 px-2.5 @min-[40rem]:grid",
                    COLS_DESKTOP
                )}
            >
                <span>{columns.date}</span>
                <span>{columns.movement}</span>
                <span>{columns.account}</span>
                <span className="text-end">{columns.amount}</span>
                <span className="text-end">{v2.columns.left}</span>
            </div>
            <div
                className={cn(
                    "text-muted-foreground text-app-caption grid min-h-[30px] items-center gap-x-2 px-1 @min-[40rem]:hidden",
                    COLS_PHONE
                )}
            >
                <span>{columns.date}</span>
                <span>{columns.movement}</span>
                <span className="text-end">{columns.amount}</span>
                <span className="text-end">{v2.columns.left}</span>
            </div>
            <div className="bg-app-fill text-app-label flex min-h-[42px] items-center justify-between gap-3 px-2.5 font-semibold">
                <span>{detail.movements}</span>
            </div>
            {row.facts.movements.toReversed().map((movement) => {
                const accountName = movementAccountName(accounts, movement, detail.outside.value);
                const balance = (
                    <span className="flex min-w-0 flex-col text-end">
                        <span className="dash-figure font-medium whitespace-nowrap tabular-nums">
                            {money(movement.balance, currency)}
                        </span>
                        <span className="text-muted-foreground text-app-caption">
                            {movement.standing === "settled" ? detail.settled : kpi[movement.standing]}
                        </span>
                    </span>
                );
                return (
                    <div data-flow={movement.id} key={movement.id}>
                        <div
                            className={cn(
                                "border-app-rule text-app-label hidden min-h-[56px] items-center gap-x-2 border-b px-2.5 @min-[40rem]:grid",
                                COLS_DESKTOP
                            )}
                        >
                            <span className="dash-figure">{date.day(movement.day)}</span>
                            <span className="flex min-w-0 flex-col">
                                <span>{kinds[movement.kind]}</span>
                                <MovementNote note={movement.note} />
                            </span>
                            <span className="text-muted-foreground truncate">{accountName}</span>
                            <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                                {money(movement.signal, currency, "always")}
                            </span>
                            {balance}
                        </div>
                        <div
                            className={cn(
                                "border-app-rule text-app-label grid min-h-[58px] items-center gap-x-2 border-b px-1 @min-[40rem]:hidden",
                                COLS_PHONE
                            )}
                        >
                            <span className="dash-figure text-app-caption">{date.day(movement.day)}</span>
                            <span className="flex min-w-0 flex-col leading-4">
                                <span className="truncate">{kinds[movement.kind]}</span>
                                <span className="text-muted-foreground text-app-caption truncate">{accountName}</span>
                                <MovementNote note={movement.note} />
                            </span>
                            <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                                {money(movement.signal, currency, "always")}
                            </span>
                            {balance}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

interface PlanRowCopy {
    catchUp: string;
    lastPayment: string;
    late: string;
    nextPayment: string;
    planned: string;
}

function planRowLabel(payment: ScheduleRow, index: number, count: number, copy: PlanRowCopy) {
    if (payment.catchUp) {
        return { danger: false, label: copy.catchUp };
    }
    if (payment.day === null) {
        return { danger: true, label: copy.late };
    }
    if (count === 1) {
        return { danger: false, label: copy.lastPayment };
    }
    if (index === 0) {
        return { danger: false, label: copy.nextPayment };
    }
    if (index === count - 1) {
        return { danger: false, label: copy.lastPayment };
    }
    return { danger: false, label: copy.planned };
}

function PlanTable({
    item,
    live,
    schedule,
}: {
    item: DueRow;
    live: NonNullable<ReturnType<typeof liveLine>>;
    schedule: NonNullable<ReturnType<typeof debtSchedule>>;
}) {
    const { page, plan, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { currency } = item.account.account;
    const copy: PlanRowCopy = {
        catchUp: v2.catchUp.value,
        lastPayment: page.lastPayment.value,
        late: page.latePayment.value,
        nextPayment: page.nextPayment.value,
        planned: page.planned.value,
    };
    return (
        <div className="mt-2 min-w-0">
            <div
                className="bg-app-fill text-app-label flex min-h-[42px] items-center justify-between gap-3 px-2.5 font-semibold"
                data-flow="plan:head"
            >
                <span>{page.payoffPlan}</span>
                <span className="shrink-0">{plan.byDate({ date: date.full(live.targetDay) })}</span>
            </div>
            {schedule.rows.map((payment, index) => {
                const { danger, label } = planRowLabel(payment, index, schedule.rows.length, copy);
                const lateDay = payment.catchUp ? v2.late : null;
                const shownDay = payment.day === null ? lateDay : date.day(payment.day);
                // Counted from the end, so a payment made at the top leaves the rows below it as they were.
                const key = `plan:${payment.day ?? "late"}-${schedule.rows.length - index}`;
                const tone = danger ? "text-app-danger-text" : "";
                return (
                    <div data-flow={key} key={key}>
                        <div
                            className={cn(
                                "border-app-rule text-app-label hidden min-h-[56px] items-center gap-x-2 border-b px-2.5 @min-[40rem]:grid",
                                COLS_DESKTOP
                            )}
                        >
                            <span className="dash-figure">{shownDay}</span>
                            <span className={tone}>{label}</span>
                            <span />
                            <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                                {money(-payment.amount, currency, "always")}
                            </span>
                            <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                                {money(payment.balance, currency)}
                            </span>
                        </div>
                        <div
                            className={cn(
                                "border-app-rule text-app-label grid min-h-[58px] items-center gap-x-2 border-b px-1 @min-[40rem]:hidden",
                                COLS_PHONE
                            )}
                        >
                            <span className="dash-figure text-app-caption">{shownDay}</span>
                            <span className={cn("truncate", tone)}>{label}</span>
                            <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                                {money(-payment.amount, currency, "always")}
                            </span>
                            <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                                {money(payment.balance, currency)}
                            </span>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function PlanFooter({
    item,
    live,
    schedule,
}: {
    item: DueRow;
    live: PlanLine;
    schedule: NonNullable<ReturnType<typeof debtSchedule>>;
}) {
    const { actions, kpi, page, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const figure = usePlanFigure();
    const date = useDateFormat();
    const { open } = useDebtFlows();
    const row = item.account;
    const { currency } = row.account;
    const progress =
        schedule.progress ??
        (row.facts.added.total > 0 ? { paid: row.facts.repaid.total, start: row.facts.added.total } : null);
    const share = progress && progress.start > 0 ? progress.paid / progress.start : 0;
    const clearDay = schedule.rows.at(-1)?.day ?? null;
    const segments: string[] = [];
    if (clearDay !== null) {
        segments.push(page.clear({ date: date.day(clearDay) }).value);
    }
    const late = item.late || live.targetDay < ledger.today || schedule.rows[0]?.day === null;
    const behind = live.behind ?? 0;
    if (late) {
        segments.push(v2.late.value);
    } else if (behind > 0) {
        segments.push(kpi.behind({ amount: money(behind, currency) }).value);
    }
    const count = schedule.rows.length;
    segments.push(count === 1 ? page.paymentLeft.value : page.paymentsLeft({ count: String(count) }).value);
    const meta = segments.join(" · ");
    const paid =
        progress === null
            ? ""
            : v2.paidMoney({
                  paid: figure(progress.paid, currency),
                  start: figure(progress.start, currency),
              }).value;
    return (
        <div data-flow="plan:foot">
            <div className="flex items-end justify-between gap-4 pt-4 pb-2">
                <div className="min-w-0">
                    <p className="text-app-body font-semibold">{paid}</p>
                    <p className="text-muted-foreground text-app-caption mt-0.5 wrap-anywhere">{meta}</p>
                </div>
                <Button
                    className="shrink-0"
                    onClick={() => open({ accountId: row.account.id, kind: "plan" })}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    {actions.changePlan}
                </Button>
            </div>
            {progress === null ? null : <Progress compact label={paid} share={share} tone="bg-app-ink" />}
        </div>
    );
}

function RunningBalance({ accounts, item, row }: { accounts: readonly AccountRow[]; item: DueRow; row: DebtRow }) {
    const { actions, page, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { open } = useDebtFlows();
    const moves = useMoves(row, askOf(item));
    const [, second] = moves;
    const settled = row.standing === "settled";
    const live = liveLine(row);
    const schedule = live === null ? null : debtSchedule(item, ledger.today);
    const ended = row.line?.endedOn ? row.line : null;
    const early = ended?.endedOn ? daysBetween(ended.endedOn, ended.targetDay) : 0;
    return (
        <section className="pt-5">
            <div className="flex min-h-9 items-center justify-between gap-3">
                <h2 className="text-app-title font-semibold tracking-[-0.01em]">{page.runningBalance}</h2>
                {second ? (
                    <Button onClick={second.run} size="sm" type="button" variant="outline">
                        {second.label}
                    </Button>
                ) : null}
            </div>
            <MovementTable accounts={accounts} row={row} />
            {live !== null && schedule !== null ? <PlanTable item={item} live={live} schedule={schedule} /> : null}
            {settled && ended !== null && ended.endedOn !== null ? <EndedPlan ended={ended} early={early} /> : null}
            {!settled && live === null ? (
                <div
                    className="border-app-rule mt-2 flex min-h-[56px] items-center justify-between gap-3 border-y px-2.5"
                    data-flow="plan:none"
                >
                    <span className="text-app-body">{v2.noPlan}</span>
                    <Button
                        onClick={() => open({ accountId: row.account.id, kind: "plan" })}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {actions.setPlan}
                    </Button>
                </div>
            ) : null}
            {live !== null && schedule !== null ? <PlanFooter item={item} live={live} schedule={schedule} /> : null}
        </section>
    );
}

function EndedPlan({ ended, early }: { ended: PlanLine; early: number }) {
    const { detail, page, plan } = useIntlayer("dashboard-debts");
    const date = useDateFormat();
    const { endedOn } = ended;
    if (endedOn === null) {
        return null;
    }
    const text =
        early > 0
            ? page.paidEarly({ date: date.day(endedOn), count: String(early) })
            : plan.paidBack({ date: date.day(endedOn) });
    return (
        <div
            className="border-app-rule flex min-h-[52px] items-center justify-between gap-3 border-b px-2.5"
            data-flow="plan:ended"
        >
            <span className="text-app-body font-semibold">{detail.plan}</span>
            <span className="text-muted-foreground text-app-label text-end">{text}</span>
        </div>
    );
}

export function DebtsPersonPage({ accountId }: { accountId: string }) {
    const { ledger } = useDashboard();
    const { model, rows: accounts } = useDebts();
    const row = peopleOf(model).find((each) => each.account.id === accountId) ?? null;
    if (row === null) {
        return <NotFound />;
    }
    const [live] = dueRows([row], ledger.today);
    const item: DueRow = live ?? {
        account: row,
        behind: 0,
        day: null,
        late: false,
        left: Math.abs(row.amount),
        next: 0,
    };
    return (
        <main className="app-page-in @container min-h-dvh min-w-0 px-3.5 pb-6 sm:px-6" ref={reflow}>
            <PersonBar item={item} row={row} />
            <PersonKpis item={item} row={row} />
            <RunningBalance accounts={accounts} item={item} row={row} />
        </main>
    );
}
