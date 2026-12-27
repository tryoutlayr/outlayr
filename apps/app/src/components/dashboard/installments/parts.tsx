import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { useNavigate } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { inMain } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useInstallmentFlows } from "./flow-context";
import { useDeleteInstallment } from "./installment-dialogs";
import { isWeekly } from "./model";
import type { Cadence, InstallmentView, PlanView } from "./model";

const DANGER_ITEM =
    "text-app-danger-text! data-highlighted:bg-app-highlight-spend data-highlighted:text-app-danger-text!";

export function useRowLabel() {
    const { row } = useIntlayer("dashboard-installments");
    return (view: Pick<PlanView, "count">, item: Pick<InstallmentView, "sequence">) =>
        item.sequence === 0 ? row.upfront.value : row.installment({ count: view.count, index: item.sequence }).value;
}

export function useCadenceShort() {
    const { ui } = useIntlayer("dashboard-installments");
    return (value: Cadence | null) => {
        if (value === null) {
            return null;
        }
        if (value.kind === "monthly") {
            return ui.cadence.monthly.value;
        }
        if (value.kind === "semimonthly") {
            return ui.cadence.twice.value;
        }
        return isWeekly(value) ? ui.cadence.weekly.value : ui.cadence.everyDays({ count: value.every }).value;
    };
}

export function useCadenceUnit() {
    const { ui } = useIntlayer("dashboard-installments");
    return (value: Cadence | null) => {
        if (value === null) {
            return null;
        }
        if (value.kind === "monthly") {
            return ui.cadence.month.value;
        }
        if (value.kind === "semimonthly") {
            return ui.cadence.twice.value;
        }
        return isWeekly(value) ? ui.cadence.week.value : ui.cadence.days({ count: value.every }).value;
    };
}

export function usePlanTerms() {
    const { plan, ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    return (view: PlanView) => {
        const rest =
            view.each === null
                ? plan.mixed({ count: view.count }).value
                : plan.each({ amount: format(view.each, view.currency), count: view.count }).value;
        if (!view.upfront) {
            return rest;
        }
        return ui.terms.upfront({ upfront: format(view.upfront.amount, view.currency), rest }).value;
    };
}

export function useConverted() {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    return (amount: number, currency: string) => {
        if (currency === ledger.currency) {
            return null;
        }
        const converted = inMain(ledger, amount, currency);
        return converted.exact ? `≈ ${money(converted.value, ledger.currency)}` : null;
    };
}

function MenuButton({ ariaLabel, className }: { ariaLabel: string; className?: string }) {
    return (
        <DropdownMenuTrigger
            render={
                <Button
                    aria-label={ariaLabel}
                    className={cn("text-muted-foreground hover:text-app-ink -mx-1 size-7 max-sm:size-9", className)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                />
            }
        >
            <Glyph icon={MoreHorizontalIcon} size={18} />
        </DropdownMenuTrigger>
    );
}

export function PlanMenu({ className = "", view }: { className?: string; view: PlanView }) {
    const { fee, menu, ui } = useIntlayer("dashboard-installments");
    const { open: editPurchase } = useAccountFlows();
    const { open } = useInstallmentFlows();
    const { money: format } = useDisplayFormat();
    const navigate = useNavigate();
    const { next } = view;
    const openPlan = () =>
        navigate({
            params: { planId: view.id },
            to: "/installments/$planId",
            viewTransition: viewTransition("push-left"),
        });
    const openAccount = () =>
        navigate({
            params: { accountId: view.account.id },
            to: "/accounts/$accountId",
            viewTransition: viewTransition("push-left"),
        });
    return (
        <DropdownMenu>
            <MenuButton ariaLabel={menu.more({ name: view.name }).value} className={className} />
            <DropdownMenuContent align="end" className="w-52 transition-none" sideOffset={4}>
                {view.finished ? (
                    <>
                        <DropdownMenuItem onClick={openAccount}>
                            {menu.openAccount({ name: view.account.name })}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => editPurchase({ kind: "editPurchase", planId: view.id })}>
                            {menu.editPurchase}
                        </DropdownMenuItem>
                    </>
                ) : (
                    <>
                        {next ? (
                            <DropdownMenuItem
                                onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}
                            >
                                {menu.pay({ amount: format(next.remaining, view.currency) })}
                            </DropdownMenuItem>
                        ) : null}
                        {next && view.left > next.remaining ? (
                            <DropdownMenuItem onClick={() => open({ kind: "payAll", planId: view.id })}>
                                {menu.payAll({ amount: format(view.left, view.currency) })}
                            </DropdownMenuItem>
                        ) : null}
                        {next ? (
                            <DropdownMenuItem
                                onClick={() =>
                                    open({ fee: true, installmentId: next.id, kind: "pay", planId: view.id })
                                }
                            >
                                {fee.add}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={openPlan}>{menu.open}</DropdownMenuItem>
                        {next ? (
                            <DropdownMenuItem
                                onClick={() => open({ installmentId: next.id, kind: "edit", planId: view.id })}
                            >
                                {menu.edit}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem onClick={() => editPurchase({ kind: "editPurchase", planId: view.id })}>
                            {menu.editPurchase}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={DANGER_ITEM}
                            onClick={() => open({ kind: "deletePending", planId: view.id })}
                            variant="destructive"
                        >
                            {ui.delete}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function DetailMenu({ className = "", view }: { className?: string; view: PlanView }) {
    const { menu } = useIntlayer("dashboard-installments");
    const { open: editPurchase } = useAccountFlows();
    const { open } = useInstallmentFlows();
    const { money: format } = useDisplayFormat();
    const navigate = useNavigate();
    const { next } = view;
    const openAccount = () =>
        navigate({
            params: { accountId: view.account.id },
            to: "/accounts/$accountId",
            viewTransition: viewTransition("push-left"),
        });
    return (
        <DropdownMenu>
            <MenuButton ariaLabel={menu.more({ name: view.name }).value} className={className} />
            <DropdownMenuContent align="end" className="w-52 transition-none" sideOffset={4}>
                {view.finished ? (
                    <>
                        <DropdownMenuItem onClick={openAccount}>
                            {menu.openAccount({ name: view.account.name })}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => editPurchase({ kind: "editPurchase", planId: view.id })}>
                            {menu.editPurchase}
                        </DropdownMenuItem>
                    </>
                ) : (
                    <>
                        {next && view.left > next.remaining ? (
                            <DropdownMenuItem
                                className="@min-[40rem]:hidden"
                                onClick={() => open({ kind: "payAll", planId: view.id })}
                            >
                                {menu.payAll({ amount: format(view.left, view.currency) })}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem onClick={openAccount}>
                            {menu.openAccount({ name: view.account.name })}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => editPurchase({ kind: "editPurchase", planId: view.id })}>
                            {menu.editPurchase}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={DANGER_ITEM}
                            onClick={() => open({ kind: "deletePending", planId: view.id })}
                            variant="destructive"
                        >
                            {menu.deletePending}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function ComingMenu({ item, view }: { item: InstallmentView; view: PlanView }) {
    const { fee, menu, ui } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const remove = useDeleteInstallment();
    const { money: format } = useDisplayFormat();
    const navigate = useNavigate();
    const openPlan = () =>
        navigate({
            params: { planId: view.id },
            to: "/installments/$planId",
            viewTransition: viewTransition("push-left"),
        });
    // The dialog pours its amount oldest first, so a later row cannot be paid on its own.
    const next = item.id === view.next?.id;
    return (
        <DropdownMenu>
            <MenuButton ariaLabel={menu.more({ name: view.name }).value} />
            <DropdownMenuContent align="end" className="w-52 transition-none" sideOffset={4}>
                {next ? (
                    <>
                        <DropdownMenuItem
                            onClick={() => open({ installmentId: item.id, kind: "pay", planId: view.id })}
                        >
                            {menu.pay({ amount: format(item.remaining, view.currency) })}
                        </DropdownMenuItem>
                        {view.left > item.remaining ? (
                            <DropdownMenuItem onClick={() => open({ kind: "payAll", planId: view.id })}>
                                {menu.payAll({ amount: format(view.left, view.currency) })}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuItem
                            onClick={() => open({ fee: true, installmentId: item.id, kind: "pay", planId: view.id })}
                        >
                            {fee.add}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={openPlan}>{menu.open}</DropdownMenuItem>
                        <DropdownMenuItem
                            onClick={() => open({ installmentId: item.id, kind: "edit", planId: view.id })}
                        >
                            {menu.edit}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={DANGER_ITEM}
                            onClick={() => open({ kind: "deletePending", planId: view.id })}
                            variant="destructive"
                        >
                            {ui.delete}
                        </DropdownMenuItem>
                    </>
                ) : (
                    <>
                        <DropdownMenuItem onClick={openPlan}>{menu.open}</DropdownMenuItem>
                        <DropdownMenuItem
                            onClick={() => open({ installmentId: item.id, kind: "edit", planId: view.id })}
                        >
                            {menu.edit}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={DANGER_ITEM}
                            onClick={() => remove(view, item)}
                            variant="destructive"
                        >
                            {menu.deleteInstallment}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function RowMenu({ className, item, view }: { className?: string; item: InstallmentView; view: PlanView }) {
    const { menu } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const remove = useDeleteInstallment();
    const { money: format } = useDisplayFormat();
    const label = useRowLabel();
    const next = item.id === view.next?.id;
    return (
        <DropdownMenu>
            <MenuButton ariaLabel={menu.more({ name: label(view, item) }).value} className={className} />
            <DropdownMenuContent align="end" className="w-52 transition-none" sideOffset={4}>
                {next ? (
                    <>
                        <DropdownMenuItem
                            onClick={() => open({ installmentId: item.id, kind: "pay", planId: view.id })}
                        >
                            {menu.pay({ amount: format(item.remaining, view.currency) })}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            onClick={() => open({ installmentId: item.id, kind: "edit", planId: view.id })}
                        >
                            {menu.edit}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={DANGER_ITEM}
                            onClick={() => remove(view, item)}
                            variant="destructive"
                        >
                            {menu.deleteInstallment}
                        </DropdownMenuItem>
                    </>
                ) : (
                    <>
                        <DropdownMenuItem
                            onClick={() => open({ installmentId: item.id, kind: "edit", planId: view.id })}
                        >
                            {menu.edit}
                        </DropdownMenuItem>
                        {item.status === "paid" ? null : (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    className={DANGER_ITEM}
                                    onClick={() => remove(view, item)}
                                    variant="destructive"
                                >
                                    {menu.deleteInstallment}
                                </DropdownMenuItem>
                            </>
                        )}
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function usePaidFrom() {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-installments");
    return (item: InstallmentView) => {
        if (item.status !== "paid") {
            return null;
        }
        if (item.paidFrom === null) {
            return detail.outside.value;
        }
        return ledger.books.accounts.find((row) => row.localId === item.paidFrom)?.name ?? null;
    };
}

export function usePlanAmountLabel() {
    const { ui } = useIntlayer("dashboard-installments");
    const label = useRowLabel();
    return (view: Pick<PlanView, "count">, item: Pick<InstallmentView, "sequence">) =>
        item.sequence === 0 ? label(view, item) : ui.indexOf({ index: item.sequence, count: view.count }).value;
}
