import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import LinkSquare02Icon from "@hugeicons/core-free-icons/LinkSquare02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { Link, useNavigate } from "@tanstack/react-router";
import { Badge } from "panelui-web/badge";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Sheet } from "panelui-web/sheet";
import { Table } from "panelui-web/table";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Card, Cell, DataTable } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { titled } from "@/components/dashboard/home/format";
import { useDocked, useWide } from "@/components/dashboard/insights/use-wide";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { SlotNotFound } from "@/components/slot-error";
import { MenuContent } from "@/components/ui/menu-content";
import { SheetContent } from "@/components/ui/sheet-content";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { Progress, Stat, Stats } from "../debts/figures";
import { PanelBar } from "../recurring/dock";
import { useInstallmentFlows } from "./flow-context";
import { useDeleteInstallment } from "./installment-dialogs";
import { InstallmentFlowsProvider } from "./installment-flows";
import { openRows, planById, planViews } from "./model";
import type { InstallmentView, PlanView } from "./model";
import {
    BADGE,
    OrderTile,
    OverdueBadge,
    PlanMenu,
    PlanSummary,
    RowStatus,
    useCadenceText,
    useDueText,
    useRowLabel,
} from "./parts";

const BAR_MENU_OVERHANG = -23;
const TABLE =
    "[&_thead_th]:h-9.25 [&_thead_th]:px-4 [&_tbody_td]:px-4 @max-[48rem]:[&_tr>*]:px-2! @max-[48rem]:[&_th]:whitespace-normal!";

function usePlan(planId: string) {
    const { ledger } = useDashboard();
    return planById(planViews(ledger), planId);
}

function PaidOffBadge({ view }: { view: PlanView }) {
    const { detail } = useIntlayer("dashboard-installments");
    const due = useDueText();
    return (
        <Badge className={BADGE} variant="success">
            {view.paidOff ? detail.paidOffOn({ date: due(view.paidOff) }) : detail.paid}
        </Badge>
    );
}

function DetailBar({ view }: { view: PlanView }) {
    const { back, menu, title } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const { money: format } = useDisplayFormat();
    const navigate = useNavigate();
    const { next, overdue } = view;
    const finished = view.finished || !next;
    return (
        <PageBar
            title={
                <span className="flex min-w-0 items-center gap-2">
                    <Button
                        aria-label={back.value}
                        className="text-muted-foreground -ms-1.5 size-7.5"
                        nativeButton={false}
                        render={
                            <Link to="/installments" viewTransition={viewTransition("push-left", { back: true })} />
                        }
                        size="icon"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft02Icon} size={18} />
                    </Button>
                    <Link
                        className="text-muted-foreground hover:text-foreground font-medium"
                        to="/installments"
                        viewTransition={viewTransition("push-left", { back: true })}
                    >
                        {title}
                    </Link>
                    <Glyph icon={ArrowRight01Icon} className="text-muted-foreground flex-none" size={14} />
                    <span className="truncate">{view.name}</span>
                    {overdue ? <OverdueBadge /> : null}
                </span>
            }
        >
            {finished ? (
                <PaidOffBadge view={view} />
            ) : (
                <>
                    {view.left > next.remaining ? (
                        <Button
                            className="max-sm:hidden"
                            onClick={() => open({ kind: "payAll", planId: view.id })}
                            variant="outline"
                        >
                            {menu.payAll({ amount: format(view.left, view.currency) })}
                        </Button>
                    ) : null}
                    <Button
                        className="hidden @[42rem]:inline-flex"
                        onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}
                    >
                        {menu.pay({ amount: format(next.remaining, view.currency) })}
                    </Button>
                </>
            )}
            <Menu>
                <Menu.Trigger
                    aria-label={menu.more({ name: view.name }).value}
                    render={<Button size="icon" variant="outline" />}
                >
                    <Glyph icon={MoreVerticalIcon} className="text-muted-foreground" />
                </Menu.Trigger>
                <MenuContent align="end" alignOffset={BAR_MENU_OVERHANG} className="w-60" sideOffset={4}>
                    {!finished && view.left > next.remaining ? (
                        <Menu.Item className="sm:hidden" onClick={() => open({ kind: "payAll", planId: view.id })}>
                            {menu.payAll({ amount: format(view.left, view.currency) })}
                        </Menu.Item>
                    ) : null}
                    <Menu.Item
                        onClick={() =>
                            navigate({
                                params: { accountId: view.account.id },
                                to: "/accounts/$accountId",
                                viewTransition: viewTransition("push-left"),
                            })
                        }
                    >
                        <Glyph icon={LinkSquare02Icon} size={16} />
                        {menu.openAccount({ name: view.account.name })}
                    </Menu.Item>
                    {finished ? null : (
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
        </PageBar>
    );
}

const rise = (children: ReactNode) => <span className="app-rise-in">{children}</span>;

function Kpis({ view }: { view: PlanView }) {
    const { detail, kpi } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const rowLabel = useRowLabel();
    const open = openRows(view).length;
    let left: ReactNode = detail.installmentsLeft({ count: open });
    if (open === 0) {
        left = detail.nothingLeft;
    } else if (open === 1) {
        left = detail.installmentsLeftOne;
    }
    const { next, overdue } = view;
    let dueLabel: ReactNode = detail.next;
    let dueValue = next?.remaining ?? overdue?.amount ?? 0;
    const due = useDueText();
    const dueNote: ReactNode = next ? `${due(next.day)} · ${rowLabel(view, next)}` : left;
    if (!next) {
        dueLabel = detail.plan;
        dueValue = view.each ?? view.scheduled;
    }
    return (
        <Stats>
            <Stat
                label={kpi.leftToPay}
                note={left}
                tone={view.left === 0 ? "text-muted-foreground" : ""}
                value={rise(format(view.left, view.currency))}
            />
            <Stat
                label={detail.paid}
                note={
                    <span className="flex min-w-0 items-center gap-1.5">
                        <AccountTile account={view.account.look} size="xs" />
                        <span className="truncate">{view.account.name}</span>
                    </span>
                }
                value={rise(format(view.paid, view.currency))}
            />
            <Stat
                compactHidden
                label={dueLabel}
                note={dueNote}
                tone={overdue ? "text-app-warn" : ""}
                value={rise(format(dueValue, view.currency))}
            />
        </Stats>
    );
}

function RowMenu({ item, view }: { item: InstallmentView; view: PlanView }) {
    const { menu } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const remove = useDeleteInstallment();
    const { money: format } = useDisplayFormat();
    const label = useRowLabel();
    return (
        <Menu>
            <Menu.Trigger
                aria-label={menu.more({ name: label(view, item) }).value}
                render={<Button className="text-muted-foreground -mx-2 size-6.5" size="icon-sm" variant="ghost" />}
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </Menu.Trigger>
            <MenuContent align="end" alignOffset={-4} className="w-60" sideOffset={4}>
                {item.id === view.next?.id ? (
                    <Menu.Item onClick={() => open({ installmentId: item.id, kind: "pay", planId: view.id })}>
                        <Glyph icon={Tick02Icon} size={16} />
                        {menu.pay({ amount: format(item.remaining, view.currency) })}
                    </Menu.Item>
                ) : null}
                <Menu.Item onClick={() => open({ installmentId: item.id, kind: "edit", planId: view.id })}>
                    <Glyph icon={PencilEdit01Icon} size={16} />
                    {menu.edit}
                </Menu.Item>
                {item.status === "paid" ? null : (
                    <>
                        <Menu.Separator />
                        <Menu.Item onClick={() => remove(view, item)} variant="destructive">
                            <Glyph icon={Delete02Icon} size={16} />
                            {menu.deleteInstallment}
                        </Menu.Item>
                    </>
                )}
            </MenuContent>
        </Menu>
    );
}

function PaidFrom({ item }: { item: InstallmentView }) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-installments");
    if (item.status !== "paid") {
        return null;
    }
    if (item.paidFrom === null) {
        return detail.outside;
    }
    return ledger.books.accounts.find((row) => row.localId === item.paidFrom)?.name ?? null;
}

function useCategoryLabel(categoryId: string | null) {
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

function Facts({ view }: { view: PlanView }) {
    const { columns, detail, plan, progress } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const due = useDueText();
    const category = useCategoryLabel(view.categoryId);
    const finisher = view.rows.toSorted((a, b) => a.day.localeCompare(b.day, "en")).at(-1);
    const open = openRows(view).length;
    const share = view.scheduled > 0 ? view.paid / view.scheduled : 0;
    let remaining: ReactNode = detail.installmentsLeft({ count: open });
    if (open === 0) {
        remaining = detail.nothingLeft;
    } else if (open === 1) {
        remaining = detail.installmentsLeftOne;
    }
    const row = "text-app-label flex min-h-10 items-center gap-3 border-b py-1.5 last:border-0";
    const figure = "dash-figure ms-auto shrink-0 font-medium tabular-nums";
    return (
        <section className="rounded-app-xl bg-card overflow-hidden border">
            <div className="flex min-w-0 items-start gap-2.5 px-4 pt-4 pb-3">
                <OrderTile look={view.look} />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-app-title min-w-0 font-semibold wrap-break-word">{view.name}</span>
                    <span className="text-muted-foreground text-app-caption flex min-w-0 items-center gap-1.5">
                        <AccountTile account={view.account.look} size="xs" />
                        <span className="truncate">{view.account.name}</span>
                    </span>
                </span>
            </div>
            <div className="border-t px-4 pb-4">
                <div className="flex flex-col gap-1 border-b py-2.5">
                    <span className="text-muted-foreground text-app-label">{detail.category}</span>
                    <span className="text-app-label min-w-0 wrap-break-word">{category ?? "–"}</span>
                </div>
                <div className={row}>
                    <span className="text-muted-foreground min-w-0 truncate">{columns.price}</span>
                    <span className={figure}>{format(view.price, view.currency)}</span>
                </div>
                {view.upfront ? (
                    <div className={row}>
                        <span className="text-muted-foreground min-w-0 truncate">{plan.upfront}</span>
                        <span className={figure}>{format(view.upfront.amount, view.currency)}</span>
                    </div>
                ) : null}
                {finisher ? (
                    <div className={row}>
                        <span className="text-muted-foreground min-w-0 truncate">{detail.finalPayment}</span>
                        <span className={figure}>{due(finisher.day)}</span>
                    </div>
                ) : null}
            </div>
            <div className="border-t px-4 py-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="text-app-label font-medium">{columns.progress}</span>
                    <span className="text-muted-foreground text-app-caption">{remaining}</span>
                </div>
                <Progress label={columns.progress.value} share={share} />
                <p className="text-muted-foreground text-app-caption mt-1.5">
                    {progress({ count: view.count, paid: view.paidCount })}
                </p>
            </div>
        </section>
    );
}

function Schedule({ view }: { view: PlanView }) {
    const { columns, detail } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const due = useDueText();
    const cadence = useCadenceText();
    const label = useRowLabel();
    const rows = view.rows.toSorted((a, b) => a.sequence - b.sequence);
    const every = cadence(view.cadence);
    return (
        <Card
            className={`min-w-0 ${TABLE}`}
            count={rows.length}
            title={
                <span className="flex min-w-0 items-baseline gap-2">
                    {detail.schedule}
                    {every ? (
                        <span className="text-muted-foreground text-app-caption font-sans font-normal">{every}</span>
                    ) : null}
                </span>
            }
        >
            <div className="@container">
                <ul className="divide-y @[36rem]:hidden">
                    {rows.map((item) => (
                        <li
                            className="text-app-label flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3"
                            key={item.id}
                        >
                            <div className="min-w-20 flex-1 wrap-anywhere">
                                <div className="dash-figure font-medium">{due(item.day)}</div>
                                <RowStatus item={item} next={item.id === view.next?.id} />
                                <div className="text-muted-foreground text-app-caption">
                                    <PaidFrom item={item} />
                                </div>
                            </div>
                            <div className="ms-auto text-end">
                                <div className="dash-figure font-medium">{format(item.owed, view.currency)}</div>
                                <div className="text-muted-foreground text-app-caption">{label(view, item)}</div>
                                <div className="text-muted-foreground text-app-caption">
                                    <span className="sr-only">{columns.leftAfter} </span>
                                    <span className="dash-figure">{format(item.leftAfter, view.currency)}</span>
                                </div>
                            </div>
                            {view.finished ? null : <RowMenu item={item} view={view} />}
                        </li>
                    ))}
                </ul>
                <div className="hidden @[36rem]:block @max-[48rem]:[&_th]:whitespace-normal! @max-[48rem]:[&_tr>*]:px-2! @max-[48rem]:[&_tr>*:nth-child(4)]:hidden">
                    <DataTable
                        head={[
                            columns.installment,
                            columns.due,
                            columns.status,
                            columns.paidFrom,
                            columns.amount,
                            columns.leftAfter,
                            "",
                        ]}
                        numbers={2}
                    >
                        {rows.map((item) => {
                            const muted = item.status === "paid" && !view.finished;
                            const next = item.id === view.next?.id;
                            return (
                                <Table.Row className={`h-17.5 ${muted ? "text-muted-foreground" : ""}`} key={item.id}>
                                    <Cell>{label(view, item)}</Cell>
                                    <Cell className="dash-figure">{due(item.day)}</Cell>
                                    <Cell>
                                        <RowStatus item={item} next={next} />
                                    </Cell>
                                    <Cell className="text-muted-foreground">
                                        <PaidFrom item={item} />
                                    </Cell>
                                    <Cell className="font-normal" figure>
                                        {format(item.owed, view.currency)}
                                    </Cell>
                                    <Cell figure>{format(item.leftAfter, view.currency)}</Cell>
                                    <Cell>
                                        <span className="flex items-center justify-end gap-3">
                                            {view.finished ? null : <RowMenu item={item} view={view} />}
                                        </span>
                                    </Cell>
                                </Table.Row>
                            );
                        })}
                    </DataTable>
                </div>
            </div>
        </Card>
    );
}

function CompactPay({ view }: { view: PlanView }) {
    const { menu } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const { money: format } = useDisplayFormat();
    const { next } = view;
    if (!next) {
        return null;
    }
    return (
        <Button
            className="w-full @[42rem]:hidden"
            onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}
        >
            {menu.pay({ amount: format(next.remaining, view.currency) })}
        </Button>
    );
}

export function InstallmentDock({
    onClose,
    onStep,
    position,
    view,
}: {
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: string | null;
    view: PlanView | null;
}) {
    const wide = useWide();
    const docked = useDocked();
    const [shown, setShown] = useState(view);
    if (view && view !== shown) {
        setShown(view);
    }
    if (docked) {
        return null;
    }
    return (
        <Sheet
            onOpenChange={(open) => (open ? undefined : onClose())}
            open={view !== null}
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
                            more={<PlanMenu view={shown} />}
                            onClose={onClose}
                            onStep={onStep}
                            position={position ?? ""}
                            title={shown.name}
                        />
                        <div className="min-h-0 flex-1 overflow-y-auto">
                            <PlanSummary view={shown} />
                        </div>
                    </>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}

function NotFound() {
    const { back, detail, title } = useIntlayer("dashboard-installments");
    return (
        <main className="@container min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <PageBar title={title} />
            <SlotNotFound back="/installments" label={back} title={detail.notFound} />
        </main>
    );
}

function DetailPage({ planId }: { planId: string }) {
    const view = usePlan(planId);
    if (!view) {
        return <NotFound />;
    }
    return (
        <main className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="flex min-w-0 flex-col gap-4.5">
                <DetailBar view={view} />
                <Kpis view={view} />
                <CompactPay view={view} />
                <div className="grid min-w-0 grid-cols-1 gap-4.5 xl:grid-cols-[1.9fr_1fr]">
                    <aside className="min-w-0 xl:col-start-2 xl:row-start-1">
                        <Facts view={view} />
                    </aside>
                    <div className="min-w-0 xl:col-start-1 xl:row-start-1">
                        <Schedule view={view} />
                    </div>
                </div>
            </div>
        </main>
    );
}

export function InstallmentDetail({ planId }: { planId: string }) {
    return (
        <InstallmentFlowsProvider>
            <DetailPage planId={planId} />
        </InstallmentFlowsProvider>
    );
}
