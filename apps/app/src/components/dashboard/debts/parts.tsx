import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import { useNavigate } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { accountRows } from "@/components/dashboard/accounts/model";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat, useWholeMoney } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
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

import { useDebtFlows } from "./flow-context";
import { debtsModel, plansOf, takesPayoffPlan } from "./model";
import type { DebtRow, Movement } from "./model";
import { removedPlans } from "./writes";

export function useDebts() {
    const { ledger, overview } = useDashboard();
    const rows = accountRows(ledger, overview);
    return { model: debtsModel(ledger, rows), rows };
}

export const peopleOf = (model: ReturnType<typeof debtsModel>) => [...model.owesYou, ...model.youOwe, ...model.settled];

export const liveLine = (row: DebtRow) => (row.line?.endedOn === null ? row.line : null);

export const settlesAtOnce = (row: DebtRow) => {
    const line = liveLine(row);
    return line !== null && line.pace !== null && line.pace.monthsLeft === 0;
};

/** The movement that opened what is owed now: borrowed or bought when you owe, lent or sold when they owe. */
export function originOf(row: DebtRow): Movement | undefined {
    return row.facts.movements.findLast((movement) =>
        row.facts.side === "owesYou" ? movement.amount < 0 : movement.amount > 0
    );
}

/** A movement's sign as the page reads it: positive grows the debt, negative shrinks it. */
export function movementSignal(row: DebtRow, movement: Pick<Movement, "amount">) {
    return row.facts.side === "owesYou" ? -movement.amount : movement.amount;
}

export interface SignalMovement {
    movement: Movement;
    signal: number;
}

/** Chronological movements with the sign the full page reads: positive grows the debt, negative shrinks it. */
export function movementsWithSignals(row: DebtRow): SignalMovement[] {
    let signed = 0;
    return [...row.facts.movements].toReversed().map((movement) => {
        const before = signed;
        signed += movement.amount;
        let side: "owesYou" | "youOwe";
        if (Math.abs(signed) > 1e-9) {
            side = signed > 0 ? "youOwe" : "owesYou";
        } else if (Math.abs(before) > 1e-9) {
            side = before > 0 ? "youOwe" : "owesYou";
        } else {
            side = movement.amount > 0 ? "youOwe" : "owesYou";
        }
        return { movement, signal: side === "owesYou" ? -movement.amount : movement.amount };
    });
}

export function movementAccountName(
    accounts: readonly Pick<AccountRow, "id" | "name">[],
    movement: Pick<Movement, "accountId" | "kind">,
    outside: string
) {
    if (movement.kind === "boughtOnCredit" || movement.kind === "soldOnCredit") {
        return "–";
    }
    const account = movement.accountId === null ? undefined : accounts.find((row) => row.id === movement.accountId);
    return account?.name ?? outside;
}

/** Plan progress copies drop cents on whole amounts, as the frames write "$320 of $800 paid". */
export function usePlanFigure() {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const { whole } = useWholeMoney(ledger.currency);
    return (amount: number, currency: string) =>
        currency === ledger.currency && Number.isInteger(amount) ? whole(amount) : money(amount, currency);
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

export function useDebtSide(row: DebtRow) {
    const { book, detail, kpi } = useIntlayer("dashboard-debts");
    if (row.card) {
        return row.standing === "owesYou" ? book.cardCredit : book.creditCard;
    }
    if (row.standing === "owesYou") {
        return kpi.owesYou;
    }
    if (row.standing === "youOwe") {
        return kpi.youOwe;
    }
    return detail.settled;
}

/** The two moves a person takes from where the balance sits: settle it, or add to it. */
export function useMoves(row: DebtRow, next = 0) {
    const { actions, pay, v2 } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    const { money } = useDisplayFormat();
    const personId = row.account.id;
    const { currency } = row.account;
    const settled = settlesAtOnce(row);
    const ask = next > 0 ? next : row.amount;
    const payNow = () =>
        open({
            accountId: personId,
            amount: next > 0 ? next : undefined,
            kind: settled ? "settle" : "pay",
        });
    const borrowMore = () => open({ kind: "new", personId, verb: "borrowed" });
    const lendMore = () => open({ kind: "new", personId, verb: "lent" });
    switch (row.standing) {
        case "owesYou": {
            return [
                { label: v2.gotPaidBackAmount({ amount: money(ask, currency) }), run: payNow },
                { label: actions.lendMore, run: lendMore },
            ];
        }
        case "youOwe": {
            return [
                { label: pay.submit({ amount: money(ask, currency) }), run: payNow },
                { label: actions.borrowMore, run: borrowMore },
            ];
        }
        default: {
            return [
                { label: actions.borrow, run: borrowMore },
                { label: actions.lend, run: lendMore },
            ];
        }
    }
}

function PlanItems({ row }: { row: DebtRow }) {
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
            <DropdownMenuItem onClick={() => open({ accountId: row.account.id, kind: "plan" })}>
                {live ? actions.changePlan : actions.setPlan}
                {live ? (
                    <span className="text-muted-foreground text-app-caption ms-auto tabular-nums">
                        {date.day(live.targetDay)}
                    </span>
                ) : null}
            </DropdownMenuItem>
            {live ? (
                <DropdownMenuItem onClick={() => remove(row.account.id)} variant="destructive">
                    {actions.removePlan}
                </DropdownMenuItem>
            ) : null}
        </>
    );
}

function DeleteItem({ row }: { row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    return (
        <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => open({ accountId: row.account.id, kind: "delete" })} variant="destructive">
                {actions.delete}
            </DropdownMenuItem>
        </>
    );
}

function RenameItem({ row }: { row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    return (
        <DropdownMenuItem onClick={() => open({ accountId: row.account.id, kind: "rename" })}>
            {actions.rename}
        </DropdownMenuItem>
    );
}

function OpenCardItem({ row }: { row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const navigate = useNavigate();
    return (
        <DropdownMenuItem
            onClick={() =>
                navigate({
                    params: { accountId: row.account.id },
                    to: "/accounts/$accountId",
                    viewTransition: viewTransition("push-left"),
                })
            }
        >
            {actions.open}
        </DropdownMenuItem>
    );
}

/** Row menu: the first move, then the other move, rename, plan and delete as the frames order them. */
export function DebtMenu({
    next,
    onOpenChange,
    row,
}: {
    next: number;
    onOpenChange?: (open: boolean) => void;
    row: DebtRow;
}) {
    const { actions } = useIntlayer("dashboard-debts");
    const [first, second] = useMoves(row, next);
    const settled = row.standing === "settled";
    return (
        <DropdownMenu onOpenChange={onOpenChange}>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={actions.more({ name: row.account.name }).value}
                        className="text-muted-foreground -mx-1 size-7"
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52" sideOffset={4}>
                {row.card ? (
                    <>
                        <OpenCardItem row={row} />
                        <PlanItems row={row} />
                    </>
                ) : (
                    <>
                        <DropdownMenuItem onClick={first?.run}>{first?.label}</DropdownMenuItem>
                        <DropdownMenuItem onClick={second?.run}>{second?.label}</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <RenameItem row={row} />
                        {settled ? null : <PlanItems row={row} />}
                        <DeleteItem row={row} />
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function DetailMenuItems({ row }: { row: DebtRow }) {
    return (
        <>
            <RenameItem row={row} />
            <PlanItems row={row} />
            <DeleteItem row={row} />
        </>
    );
}

/** The inspector's more menu: the other move, then rename, plan and delete. Text only. */
export function DetailMenu({ moves: withMoves = true, row }: { moves?: boolean; row: DebtRow }) {
    const { actions } = useIntlayer("dashboard-debts");
    const moves = useMoves(row);
    let shown: typeof moves = [];
    if (withMoves) {
        shown = row.standing === "settled" ? moves : moves.slice(1);
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={actions.more({ name: row.account.name }).value}
                        className="text-muted-foreground"
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52" sideOffset={4}>
                {row.card ? (
                    <>
                        <OpenCardItem row={row} />
                        <PlanItems row={row} />
                    </>
                ) : (
                    <>
                        {shown.map((move) => (
                            <DropdownMenuItem key={move.label.value} onClick={move.run}>
                                {move.label}
                            </DropdownMenuItem>
                        ))}
                        <DetailMenuItems row={row} />
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function OpenFullPage({ row }: { row: DebtRow }) {
    const { page } = useIntlayer("dashboard-debts");
    const navigate = useNavigate();
    return (
        <Button
            className="w-full"
            onClick={() =>
                navigate({
                    params: { accountId: row.account.id },
                    to: "/debts/$accountId",
                    viewTransition: viewTransition("push-left"),
                })
            }
            variant="outline"
        >
            {page.openFull}
            <Glyph icon={ArrowUpRight01Icon} size={15} />
        </Button>
    );
}
