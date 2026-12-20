import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { Progress } from "./figures";
import { useDebtFlows } from "./flow-context";
import { askOf, debtSchedule, takesPayoffPlan } from "./model";
import type { DebtRow, DueRow } from "./model";
import {
    DetailMenu,
    liveLine,
    movementAccountName,
    movementsWithSignals,
    originOf,
    settlesAtOnce,
    useDebtSide,
    usePlanFigure,
} from "./parts";

function PanelHeader({
    onClose,
    onStep,
    position,
    row,
}: {
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    row: DebtRow;
}) {
    const { page } = useIntlayer("dashboard-debts");
    return (
        <div className="border-app-rule flex h-[52px] shrink-0 items-center border-b px-4">
            <span className="dash-figure text-muted-foreground text-app-caption min-w-0 truncate tabular-nums">
                {position}
            </span>
            <span className="ms-auto flex shrink-0 items-center gap-0.5">
                {onStep === null ? null : (
                    <>
                        <Button
                            aria-label={page.previous.value}
                            className="text-muted-foreground size-7 max-sm:size-11"
                            onClick={() => onStep(-1)}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowUp01Icon} size={17} />
                        </Button>
                        <Button
                            aria-label={page.next.value}
                            className="text-muted-foreground size-7 max-sm:size-11"
                            onClick={() => onStep(1)}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowDown01Icon} size={17} />
                        </Button>
                    </>
                )}
                <DetailMenu row={row} />
                <Button
                    aria-label={page.close.value}
                    className="text-muted-foreground size-7 max-sm:size-11"
                    onClick={onClose}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={Cancel01Icon} size={17} />
                </Button>
            </span>
        </div>
    );
}

function ScheduleTable({ item }: { item: DueRow }) {
    const { columns, page, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const debt = item.account;
    const { currency } = debt.account;
    const schedule = debtSchedule(item, ledger.today);
    if (schedule === null) {
        return null;
    }
    const line = liveLine(debt);
    const targetDay = line?.targetDay ?? item.day ?? null;
    return (
        <div className="mt-2 min-w-0">
            <div className="border-app-rule text-muted-foreground text-app-caption grid min-h-8 grid-cols-[1fr_1fr_1fr] items-center gap-2 border-b">
                <span>{page.payment}</span>
                <span className="text-end">{columns.amount}</span>
                <span className="text-end">{v2.columns.left}</span>
            </div>
            {schedule.rows.map((payment, index) => {
                const shownDay = payment.day ?? targetDay;
                return (
                    <div
                        className="border-app-rule text-app-label grid min-h-10 grid-cols-[1fr_1fr_1fr] items-center gap-2 border-b"
                        key={`${payment.day ?? "late"}-${index}`}
                    >
                        <span className="flex min-w-0 flex-col leading-5">
                            <span className="dash-figure">{shownDay === null ? "" : date.day(shownDay)}</span>
                            {payment.catchUp ? (
                                <span className="text-muted-foreground text-app-caption">{v2.catchUp}</span>
                            ) : null}
                        </span>
                        <span className="dash-figure text-end font-medium whitespace-nowrap tabular-nums">
                            {money(payment.amount, currency)}
                        </span>
                        <span className="dash-figure text-end whitespace-nowrap tabular-nums">
                            {money(payment.balance, currency)}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

function InspectorSummary({ item }: { item: DueRow }) {
    const { book } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const debt = item.account;
    const { currency } = debt.account;
    const side = useDebtSide(debt);
    const origin = originOf(debt);
    let note = origin?.note;
    if (debt.card) {
        note = debt.standing === "owesYou" ? book.cardCredit : book.creditCard;
    }
    return (
        <div className="mt-5 mb-3.5 flex items-start justify-between gap-4">
            <div className="min-w-0">
                <div className="text-app-heading min-w-0 font-semibold tracking-[-0.01em] wrap-anywhere">
                    {debt.account.name}
                </div>
                {note ? (
                    <div className="text-muted-foreground text-app-caption min-w-0 wrap-anywhere">{note}</div>
                ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-end">
                <span className="dash-figure text-[30px] leading-8 font-semibold tracking-[-0.04em] whitespace-nowrap tabular-nums">
                    {money(item.left, currency)}
                </span>
                {debt.card ? null : (
                    <span className="text-muted-foreground text-app-caption whitespace-nowrap">{side}</span>
                )}
            </div>
        </div>
    );
}

function InspectorPlan({ item, onPlan }: { item: DueRow; onPlan: () => void }) {
    const { actions, kpi, page, plan, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const figure = usePlanFigure();
    const date = useDateFormat();
    const debt = item.account;
    const { currency } = debt.account;
    const line = liveLine(debt);
    const schedule = line === null ? null : debtSchedule(item, ledger.today);
    if (line === null || schedule === null) {
        return (
            <div className="flex min-h-[52px] items-center justify-between gap-3">
                <span className="text-app-body">{v2.noPlan}</span>
                {takesPayoffPlan(debt.account) ? (
                    <Button onClick={onPlan} size="sm" type="button" variant="outline">
                        {actions.setPlan}
                    </Button>
                ) : null}
            </div>
        );
    }
    const clearDay = schedule.rows.at(-1)?.day ?? line.targetDay;
    const behind = line.behind ?? 0;
    const late = line.targetDay < ledger.today;
    const { progress } = schedule;
    const multi = schedule.rows.length > 1;
    const share = progress && progress.start > 0 ? progress.paid / progress.start : 0;
    let status: ReactNode = null;
    if (late) {
        status = <div className="text-app-danger-text text-app-label mt-1.5">{v2.late}</div>;
    } else if (behind > 0) {
        status = (
            <div className="mt-1.5 flex items-center justify-between gap-3">
                <span className="text-app-label">{kpi.behind({ amount: money(behind, currency) })}</span>
                <span className="text-muted-foreground text-app-caption">
                    {page.clear({ date: date.day(clearDay) })}
                </span>
            </div>
        );
    } else if (progress !== null && multi) {
        const paid = v2.paidMoney({
            paid: figure(progress.paid, currency),
            start: figure(progress.start, currency),
        });
        status = (
            <>
                <Progress className="mt-3" label={paid.value} share={share} tone="bg-app-ink" />
                <div className="text-muted-foreground text-app-caption mt-1.5 flex items-center justify-between gap-3">
                    <span className="dash-figure">{paid}</span>
                    <span>{page.clear({ date: date.day(clearDay) })}</span>
                </div>
            </>
        );
    }
    return (
        <section className="mt-2 min-w-0">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-app-body font-semibold">{page.payoffPlan}</h3>
                <span className="text-muted-foreground text-app-caption">
                    {plan.byDate({ date: date.full(line.targetDay) })}
                </span>
            </div>
            {status}
            <ScheduleTable item={item} />
        </section>
    );
}

function InspectorMovements({ accounts, item }: { accounts: readonly AccountRow[]; item: DueRow }) {
    const { detail, kinds } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const debt = item.account;
    const { currency } = debt.account;
    const { movements } = debt.facts;
    const rows = movementsWithSignals(debt).toReversed();
    return (
        <section className="mt-5 min-w-0">
            <div className="mb-1 flex items-center justify-between gap-3">
                <h3 className="text-app-body font-semibold">{detail.movements}</h3>
                <span className="dash-figure text-muted-foreground text-app-caption">{movements.length}</span>
            </div>
            {movements.length === 0 ? (
                <p className="text-muted-foreground text-app-label py-3">{detail.noMovements}</p>
            ) : (
                rows.map(({ movement, signal }) => {
                    const accountName = movementAccountName(accounts, movement, detail.outside.value);
                    return (
                        <div
                            className="border-app-rule grid min-h-[52px] grid-cols-[54px_minmax(0,1fr)_auto] items-center gap-2 border-b"
                            key={movement.id}
                        >
                            <span className="dash-figure text-muted-foreground text-app-caption">
                                {date.day(movement.day)}
                            </span>
                            <span className="flex min-w-0 flex-col leading-5">
                                <span className="text-app-label truncate">{kinds[movement.kind]}</span>
                                <span className="text-muted-foreground text-app-caption truncate">{accountName}</span>
                            </span>
                            <span className="dash-figure text-app-label text-end font-medium whitespace-nowrap tabular-nums">
                                {money(signal, currency, "always")}
                            </span>
                        </div>
                    );
                })
            )}
        </section>
    );
}

function InspectorActions({ item, onClose }: { item: DueRow; onClose: () => void }) {
    const { actions, pay, page, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const navigate = useNavigate();
    const { open } = useDebtFlows();
    const debt = item.account;
    const { currency } = debt.account;
    const settled = debt.standing === "settled";
    if (debt.card) {
        return (
            <div className="pt-5">
                <Button
                    className="w-full"
                    onClick={() => {
                        onClose();
                        void navigate({
                            params: { accountId: debt.account.id },
                            to: "/accounts/$accountId",
                            viewTransition: viewTransition("push-left"),
                        });
                    }}
                    type="button"
                    variant="outline"
                >
                    {actions.open}
                </Button>
            </div>
        );
    }
    const next = askOf(item);
    const full = settlesAtOnce(debt);
    const label =
        debt.standing === "owesYou"
            ? v2.gotPaidBackAmount({ amount: money(next, currency) })
            : pay.submit({ amount: money(next, currency) });
    return (
        <div className="flex flex-col gap-2 pt-5">
            {settled ? null : (
                <Button
                    className="w-full"
                    onClick={() => open({ accountId: debt.account.id, amount: next, kind: full ? "settle" : "pay" })}
                    type="button"
                    variant="default"
                >
                    {label}
                </Button>
            )}
            <Button
                className="w-full"
                nativeButton={false}
                render={<Link params={{ accountId: debt.account.id }} to="/debts/$accountId" />}
                variant="outline"
            >
                {page.openFull}
                <Glyph icon={ArrowUpRight01Icon} size={15} />
            </Button>
        </div>
    );
}

function InspectorBody({
    accounts,
    item,
    onClose,
    onPlan,
    step,
}: {
    accounts: readonly AccountRow[];
    item: DueRow;
    onClose: () => void;
    onPlan: () => void;
    step?: 1 | -1;
}) {
    const debt = item.account;
    const settled = debt.standing === "settled";
    let stepDirection: "next" | "prev" | undefined;
    if (step === 1) {
        stepDirection = "next";
    } else if (step === -1) {
        stepDirection = "prev";
    }
    return (
        <div
            className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]",
                step === undefined ? "app-rise-in" : "app-step-in"
            )}
            data-step={stepDirection}
        >
            <InspectorSummary item={item} />
            {settled ? null : <InspectorPlan item={item} onPlan={onPlan} />}
            {debt.card ? null : <InspectorMovements accounts={accounts} item={item} />}
            <InspectorActions item={item} onClose={onClose} />
        </div>
    );
}

function InspectorPanel({
    accounts,
    item,
    onClose,
    onPlan,
    onStep,
    position,
    step,
}: {
    accounts: readonly AccountRow[];
    item: DueRow;
    onClose: () => void;
    onPlan: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReactNode;
    step?: 1 | -1;
}) {
    return (
        <>
            <PanelHeader onClose={onClose} onStep={onStep} position={position} row={item.account} />
            <InspectorBody
                accounts={accounts}
                item={item}
                key={item.account.account.id}
                onClose={onClose}
                onPlan={onPlan}
                step={step}
            />
        </>
    );
}

export function DebtInspector({
    accounts,
    onClose,
    onPlan,
    onStep,
    openerOf,
    position,
    row,
    step,
}: {
    accounts: readonly AccountRow[];
    onClose: () => void;
    onPlan: (row: DueRow) => void;
    onStep: ((by: 1 | -1) => void) | null;
    openerOf: (id: string) => HTMLElement | null;
    position: ReactNode;
    row: DueRow | null;
    step?: 1 | -1;
}) {
    const phone = useViewport({ below: 40 });
    const [shown, setShown] = useState(row);
    if (row !== null && row !== shown) {
        setShown(row);
    }
    if (shown === null) {
        return null;
    }
    const { id } = shown.account.account;
    const panel = (
        <InspectorPanel
            accounts={accounts}
            item={shown}
            onClose={onClose}
            onPlan={() => onPlan(shown)}
            onStep={onStep}
            position={position}
            step={step}
        />
    );
    if (phone) {
        return (
            <Drawer
                onOpenChange={(open) => (open ? undefined : onClose())}
                open={row !== null}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl max-h-[92dvh]"
                    finalFocus={() => openerOf(id)}
                >
                    <DrawerTitle className="sr-only">{shown.account.account.name}</DrawerTitle>
                    {panel}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Sheet onOpenChange={(open) => (open ? undefined : onClose())} open={row !== null}>
            <SheetContent
                className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-xl top-3! right-3! bottom-auto! left-auto! h-auto! max-h-[calc(100dvh-1.5rem)]! w-[392px]! max-w-[calc(100vw-1.5rem)]! gap-0 border p-0 shadow-(--shadow-app-sheet) transition-[opacity,translate] duration-(--duration-app-slide) ease-(--ease-app-slide) data-ending-style:duration-(--duration-app-press)"
                finalFocus={() => openerOf(id)}
                side="right"
            >
                <SheetTitle className="sr-only">{shown.account.account.name}</SheetTitle>
                {panel}
            </SheetContent>
        </Sheet>
    );
}
