import ArrowDown02Icon from "@hugeicons/core-free-icons/ArrowDown02Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUp02Icon from "@hugeicons/core-free-icons/ArrowUp02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import { Link } from "@tanstack/react-router";
import { Badge } from "panelui-web/badge";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Sheet } from "panelui-web/sheet";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Card, Cell, DataTable } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDocked, useWide } from "@/components/dashboard/insights/use-wide";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { SlotNotFound } from "@/components/slot-error";
import { MenuContent } from "@/components/ui/menu-content";
import { SheetContent } from "@/components/ui/sheet-content";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { stretch } from "@/lib/svg-stretch";

import { PanelBar } from "../recurring/dock";
import { DebtFlowsProvider } from "./debt-flows";
import { Progress, Stat, Stats } from "./figures";
import { useDebtFlows } from "./flow-context";
import { askOf, debtSchedule, dueRows, takesPayoffPlan } from "./model";
import type { DebtRow, DueRow, Movement } from "./model";
import {
    BehindBadge,
    DetailMenu,
    DetailMenuItems,
    OnTrackBadge,
    PersonSummary,
    liveLine,
    peopleOf,
    settlesAtOnce,
    useMoves,
    useDebts,
} from "./parts";

const BAR_MENU_OVERHANG = -23;
const TABLE =
    "[&_thead_th]:h-9.25 [&_thead_th]:px-4 [&_tbody_td]:px-4 @max-[48rem]:[&_tr>*]:px-2! @max-[48rem]:[&_th]:whitespace-normal!";
const CHART_WIDTH = 100;
const CHART_HEIGHT = 36;
const CHART_PAD = 2;

const rise = (children: ReactNode) => <span className="app-rise-in">{children}</span>;

function useDetail(accountId: string) {
    const { model, rows } = useDebts();
    const row = peopleOf(model).find((each) => each.account.id === accountId) ?? null;
    return { accounts: rows, row };
}

function DetailBar({ item, row }: { item: DueRow; row: DebtRow }) {
    const { actions, back, detail, pay, settle, title } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const { open } = useDebtFlows();
    const next = askOf(item);
    const moves = useMoves(row, next);
    const settled = row.standing === "settled";
    const figure = money(item.left, row.account.currency);
    const settleOnly = settlesAtOnce(row);
    const partial = next < item.left;
    const settleNow = () => open({ accountId: row.account.id, kind: "settle" });
    return (
        <PageBar
            title={
                <span className="flex min-w-0 items-center gap-2">
                    <Button
                        aria-label={back.value}
                        className="text-muted-foreground -ms-1.5 size-7.5"
                        nativeButton={false}
                        render={<Link to="/debts" viewTransition={viewTransition("push-left", { back: true })} />}
                        size="icon"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={16} />
                    </Button>
                    <Link
                        className="text-muted-foreground hover:text-foreground font-normal"
                        to="/debts"
                        viewTransition={viewTransition("push-left", { back: true })}
                    >
                        {title}
                    </Link>
                    <Glyph icon={ArrowRight01Icon} className="text-muted-foreground flex-none" size={14} />
                    <span className="truncate">{row.account.name}</span>
                    {settled ? (
                        <Badge className="text-app-caption! ms-1 h-5.5 rounded-md px-2 font-medium" variant="success">
                            {detail.settled}
                        </Badge>
                    ) : null}
                </span>
            }
        >
            {settled ? null : (
                <>
                    {partial ? (
                        <Button className="max-sm:hidden" onClick={settleNow} variant="outline">
                            {settle.submit({ amount: figure })}
                        </Button>
                    ) : null}
                    <Button onClick={moves[0]?.run}>
                        {settleOnly
                            ? settle.submit({ amount: figure })
                            : pay.record({ amount: money(next, row.account.currency) })}
                    </Button>
                </>
            )}
            <Menu>
                <Menu.Trigger
                    aria-label={actions.more({ name: row.account.name }).value}
                    render={<Button size="icon" variant="outline" />}
                >
                    <Glyph icon={MoreVerticalIcon} className="text-muted-foreground" />
                </Menu.Trigger>
                <MenuContent align="end" alignOffset={BAR_MENU_OVERHANG} className="w-60" sideOffset={4}>
                    {settled || settleOnly ? null : (
                        <Menu.Item className={partial ? "sm:hidden" : undefined} onClick={settleNow}>
                            {settle.submit({ amount: figure })}
                        </Menu.Item>
                    )}
                    {(settled ? moves : moves.slice(1)).map((move) => (
                        <Menu.Item key={move.label.value} onClick={move.run}>
                            <Glyph icon={move.icon} size={16} />
                            {move.label}
                        </Menu.Item>
                    ))}
                    <DetailMenuItems row={row} />
                </MenuContent>
            </Menu>
        </PageBar>
    );
}

function Kpis({ item, row }: { item: DueRow; row: DebtRow }) {
    const { ledger } = useDashboard();
    const { detail, kpi, plan, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { added, repaid, since } = row.facts;
    const { currency } = row.account;
    const lent = row.facts.side === "owesYou";
    const schedule = debtSchedule(item, ledger.today);
    const original = row.facts.movements.findLast((movement) =>
        row.facts.side === "owesYou" ? movement.amount < 0 : movement.amount > 0
    );
    const originalDay = original?.day ?? since ?? row.lastDay;
    const times = (count: number) => (count === 1 ? detail.once : detail.times({ count }));
    let balanceLabel: ReactNode = detail.balance;
    if (row.standing === "owesYou") {
        balanceLabel = kpi.owesYou;
    } else if (row.standing === "youOwe") {
        balanceLabel = kpi.youOwe;
    }
    let sinceNote: ReactNode =
        row.standing === "settled" ? plan.paidBack({ date: date.day(since ?? row.lastDay) }) : null;
    if (row.standing !== "settled") {
        sinceNote = schedule ? v2.leftCount({ count: schedule.rows.length }) : v2.noPlan;
    }
    return (
        <Stats>
            <Stat
                label={lent ? detail.lent : detail.borrowed}
                note={date.day(originalDay)}
                value={rise(money(added.total, currency))}
            />
            <Stat label={detail.paidBack} note={times(repaid.count)} value={rise(money(repaid.total, currency))} />
            <Stat compactHidden label={balanceLabel} note={sinceNote} value={rise(money(row.amount, currency))} />
        </Stats>
    );
}

function DeclineChart({ item }: { item: DueRow }) {
    const { ledger } = useDashboard();
    const schedule = debtSchedule(item, ledger.today);
    if (schedule === null || schedule.rows.length < 2) {
        return null;
    }
    const points = [item.left, ...schedule.rows.map((payment) => payment.balance)];
    const max = Math.max(...points, 1);
    const step = CHART_WIDTH / (points.length - 1);
    const line = points
        .map((value, index) => {
            const x = index * step;
            const y = CHART_PAD + (1 - Math.max(0, Math.min(1, value / max))) * (CHART_HEIGHT - CHART_PAD * 2);
            return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
        })
        .join(" ");
    const area = `${line} L${CHART_WIDTH} ${CHART_HEIGHT} L0 ${CHART_HEIGHT} Z`;
    return (
        <svg
            aria-hidden
            className="app-rise-in text-app-tint mt-4 h-24 w-full"
            preserveAspectRatio="none"
            ref={stretch}
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        >
            <path d={area} fill="currentColor" opacity="0.1" />
            <path d={line} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
    );
}

function PlanPanel({ item, row }: { item: DueRow; row: DebtRow }) {
    const { ledger } = useDashboard();
    const { actions, detail, plan, v2 } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const live = liveLine(row);
    const { currency, name } = row.account;
    const { added, repaid } = row.facts;
    const schedule = debtSchedule(item, ledger.today);
    const owed = row.standing === "owesYou";
    const progress = schedule?.progress ?? (added.total > 0 ? { paid: repaid.total, start: added.total } : null);
    const ended = row.line?.endedOn;
    const share = progress && progress.start > 0 ? progress.paid / progress.start : 0;
    let aside: ReactNode = null;
    if (live) {
        aside = live.behind ? <BehindBadge amount={live.behind} currency={currency} /> : <OnTrackBadge />;
    }
    const editable = live !== null || takesPayoffPlan(row.account);
    const action = editable ? (
        <Button onClick={() => open({ accountId: row.account.id, kind: "plan" })} size="sm" variant="outline">
            {live ? actions.changePlan : actions.setPlan}
        </Button>
    ) : null;
    if (live === null) {
        return (
            <Card action={action} className="min-w-0" title={detail.plan}>
                <div className="px-5 py-4">
                    <p className="text-muted-foreground text-app-label">
                        {ended ? plan.paidBack({ date: date.day(ended) }) : plan.none}
                    </p>
                </div>
            </Card>
        );
    }
    const facts = { date: date.day(live.targetDay), name };
    return (
        <Card action={action} aside={aside} className="min-w-0" title={detail.plan}>
            <div className="px-5 pt-4 pb-5">
                <p className="text-app-label font-medium">{owed ? detail.theyPay(facts) : detail.youPay(facts)}</p>
                <div className="mt-4">
                    <Progress
                        label={detail.paidBack.value}
                        share={share}
                        tone={owed ? "bg-app-income" : "bg-app-tint"}
                    />
                </div>
                <div className="dash-figure text-muted-foreground text-app-caption mt-1.5 flex flex-wrap justify-between gap-2">
                    <span>
                        {progress
                            ? v2.paidMoney({
                                  paid: money(progress.paid, currency),
                                  start: money(progress.start, currency),
                              })
                            : null}
                    </span>
                    <span>
                        {(owed ? detail.lentTotal : detail.borrowedTotal)({ amount: money(added.total, currency) })}
                    </span>
                </div>
                <DeclineChart item={item} />
            </div>
        </Card>
    );
}

function AccountCell({ accounts, movement }: { accounts: readonly AccountRow[]; movement: Movement }) {
    const { detail } = useIntlayer("dashboard-debts");
    if (movement.kind === "boughtOnCredit" || movement.kind === "soldOnCredit") {
        return <span className="text-muted-foreground">–</span>;
    }
    const account = accounts.find((row) => row.id === movement.accountId);
    if (!account) {
        return <span className="text-muted-foreground">{detail.outside}</span>;
    }
    return (
        <span className="flex min-w-0 items-center gap-2">
            <AccountTile account={account.look} size="sm" />
            <span className="max-w-36 min-w-0 truncate">{account.name}</span>
        </span>
    );
}

function Movements({ accounts, row }: { accounts: readonly AccountRow[]; row: DebtRow }) {
    const { columns, detail, kinds } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { movements } = row.facts;
    const { currency } = row.account;
    return (
        <Card className={`min-w-0 ${TABLE}`} count={movements.length} title={detail.movements}>
            {movements.length === 0 ? (
                <p className="text-muted-foreground text-app-label px-4 py-6">{detail.noMovements}</p>
            ) : (
                <div className="@container">
                    <ul className="divide-y @[36rem]:hidden">
                        {movements.map((movement) => (
                            <li
                                className="text-app-label flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3"
                                key={movement.id}
                            >
                                <div className="min-w-20 flex-1 wrap-anywhere">
                                    <span className="font-medium">{kinds[movement.kind]}</span>
                                    <div className="text-muted-foreground text-app-caption flex flex-wrap gap-x-1.5">
                                        <span className="dash-figure">{date.day(movement.day)}</span>
                                        <AccountCell accounts={accounts} movement={movement} />
                                        {movement.note}
                                    </div>
                                </div>
                                <div className="ms-auto flex flex-col text-end">
                                    <span
                                        className={`dash-figure font-medium ${movement.amount > 0 ? "text-app-income" : "text-app-spend"}`}
                                    >
                                        {money(movement.amount, currency, "always")}
                                    </span>
                                    <span className="text-muted-foreground text-app-caption">
                                        <span className="sr-only">{columns.balance} </span>
                                        <span className="dash-figure">{money(movement.balance, currency)}</span>
                                    </span>
                                </div>
                            </li>
                        ))}
                    </ul>
                    <div className="hidden @[36rem]:block">
                        <DataTable
                            head={[columns.date, columns.movement, columns.account, columns.amount, columns.balance]}
                            numbers={1}
                        >
                            {movements.map((movement) => (
                                <Table.Row className="h-14" key={movement.id}>
                                    <Cell className="dash-figure text-muted-foreground text-app-label">
                                        {date.day(movement.day)}
                                    </Cell>
                                    <Cell className="w-full max-w-0 min-w-32">
                                        <span className="text-app-label flex items-center gap-2.5 font-medium">
                                            <span className="bg-app-fill text-muted-foreground rounded-app-sm flex size-6.5 shrink-0 items-center justify-center">
                                                <Glyph
                                                    icon={movement.amount > 0 ? ArrowDown02Icon : ArrowUp02Icon}
                                                    size={14}
                                                />
                                            </span>
                                            <span className="flex min-w-0 flex-col leading-5">
                                                <span className="truncate">{kinds[movement.kind]}</span>
                                                {movement.note ? (
                                                    <span className="text-muted-foreground text-app-caption truncate">
                                                        {movement.note}
                                                    </span>
                                                ) : null}
                                            </span>
                                        </span>
                                    </Cell>
                                    <Cell className="text-app-label">
                                        <AccountCell accounts={accounts} movement={movement} />
                                    </Cell>
                                    <Cell className={movement.amount > 0 ? "text-app-income" : "text-app-spend"} figure>
                                        {money(movement.amount, currency, "always")}
                                    </Cell>
                                    <Cell figure>{money(movement.balance, currency)}</Cell>
                                </Table.Row>
                            ))}
                        </DataTable>
                    </div>
                </div>
            )}
        </Card>
    );
}

export function DebtDock({
    onClose,
    onStep,
    position,
    row,
    step,
}: {
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: string | null;
    row: DueRow | null;
    step?: 1 | -1;
}) {
    const wide = useWide();
    const docked = useDocked();
    // The sheet slides out after the row clears, so it keeps the row it was showing.
    const [shown, setShown] = useState(row);
    if (row && row !== shown) {
        setShown(row);
    }
    if (docked) {
        return null;
    }
    return (
        <Sheet
            onOpenChange={(open) => (open ? undefined : onClose())}
            open={row !== null}
            side={wide ? "right" : "bottom"}
        >
            <SheetContent
                className={wide ? "sm:w-[min(24rem,calc(100vw-2*var(--sheet-gap)))]" : undefined}
                showClose={false}
                showGrabber={false}
                size={wide ? "auto" : "full"}
            >
                {shown ? (
                    <>
                        <PanelBar
                            docked={false}
                            more={<DetailMenu row={shown.account} />}
                            onClose={onClose}
                            onStep={onStep}
                            position={position ?? ""}
                            title={shown.account.account.name}
                        />
                        <div
                            className={`min-h-0 flex-1 overflow-y-auto ${step ? "app-step-in" : ""}`}
                            data-step={step === -1 ? "prev" : "next"}
                        >
                            <PersonSummary item={shown} />
                        </div>
                    </>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}

function NotFound() {
    const { back, detail, title } = useIntlayer("dashboard-debts");
    return (
        <main className="@container min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <PageBar title={title} />
            <SlotNotFound back="/debts" label={back} title={detail.notFound} />
        </main>
    );
}

function DetailPage({ accountId }: { accountId: string }) {
    const { ledger } = useDashboard();
    const { accounts, row } = useDetail(accountId);
    if (!row) {
        return <NotFound />;
    }
    const [open] = dueRows(ledger, [row], ledger.today);
    const item: DueRow = open ?? {
        account: row,
        behind: 0,
        day: null,
        late: false,
        left: Math.abs(row.amount),
        next: 0,
    };
    return (
        <main className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="flex min-w-0 flex-col gap-4.5">
                <DetailBar item={item} row={row} />
                <Kpis item={item} row={row} />
                <div className="grid min-w-0 grid-cols-1 gap-4.5 xl:grid-cols-[1.9fr_1fr]">
                    <div className="order-2 min-w-0 xl:order-0 xl:col-start-1 xl:row-start-1">
                        <PlanPanel item={item} row={row} />
                    </div>
                    <aside className="order-1 min-w-0 xl:order-0 xl:col-start-2 xl:row-span-2 xl:row-start-1">
                        <section className="rounded-app-xl bg-card overflow-hidden border">
                            <PersonSummary item={item} showLink={false} />
                        </section>
                    </aside>
                    <div className="order-3 min-w-0 xl:order-0 xl:col-start-1 xl:row-start-2">
                        <Movements accounts={accounts} row={row} />
                    </div>
                </div>
            </div>
        </main>
    );
}

export function DebtDetail({ accountId }: { accountId: string }) {
    return (
        <DebtFlowsProvider>
            <DetailPage accountId={accountId} />
        </DebtFlowsProvider>
    );
}
