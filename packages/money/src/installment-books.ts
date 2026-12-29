import { installmentAllocations } from "./installment-allocations";
import { planStanding } from "./installments";
import { COUNTED_WHOLE, schedulesByPurchase } from "./installments-by-month";
import type { SchedulesByPurchase } from "./installments-by-month";

interface Stored {
    deletedAt: number | null;
    localId: string;
}

interface PlanStored extends Stored {
    accountId: string;
    transactionId: string;
}

interface TransferStored extends Stored {
    date: number;
    fromAccountId: string;
    installmentPlanId?: string | null | undefined;
    toAccountId: string;
    toAmount: number;
    toCurrency: string;
}

interface AllocationBooks {
    accounts: readonly (Stored & { currency: string })[];
    installmentAllocations: readonly (Stored & {
        amount: number;
        dateCreated: number;
        planId: string;
        transferId: string;
    })[];
    installmentPlans: readonly PlanStored[];
    transfers: readonly TransferStored[];
}

interface PlanEntry extends Stored {
    accountId?: string | null | undefined;
    amount: number;
    currency: string | null;
    date: number;
    income: boolean;
    installmentId?: string | null | undefined;
}

const at = (value: number | null) => (value === null ? null : new Date(value));

const live = <Row extends { deletedAt: number | null }>(rows: readonly Row[]) =>
    rows.filter((row) => row.deletedAt === null);

export function effectiveAllocations(books: AllocationBooks) {
    const currencyOf = new Map(books.accounts.map((account) => [account.localId, account.currency]));
    return installmentAllocations(
        books.installmentPlans.map((plan) => ({
            accountId: plan.accountId,
            currency: currencyOf.get(plan.accountId),
            deletedAt: at(plan.deletedAt),
            id: plan.localId,
        })),
        books.transfers.map((row) => ({
            date: new Date(row.date),
            deletedAt: at(row.deletedAt),
            fromAccountId: row.fromAccountId,
            id: row.localId,
            installmentPlanId: row.installmentPlanId ?? null,
            toAccountId: row.toAccountId,
            toAmount: row.toAmount,
            toCurrency: row.toCurrency,
        })),
        books.installmentAllocations.map((row) => ({
            amount: row.amount,
            dateCreated: new Date(row.dateCreated),
            deletedAt: at(row.deletedAt),
            id: row.localId,
            planId: row.planId,
            transferId: row.transferId,
        }))
    );
}

export interface FreePayment {
    date: number;
    /** What no allocation has claimed, in the account's currency. */
    free: number;
    fromAccountId: string;
    toAmount: number;
    transferId: string;
}

/** Live, untagged transfers into a card between two instants that still have money no plan claimed, newest first. */
export function freePayments(
    books: AllocationBooks,
    accountId: string,
    { since, until }: { since: number; until: number }
): FreePayment[] {
    const account = live(books.accounts).find((row) => row.localId === accountId);
    if (!account) {
        return [];
    }
    const { freeByTransfer } = effectiveAllocations(books);
    return live(books.transfers)
        .flatMap((row): FreePayment[] => {
            const free = freeByTransfer.get(row.localId) ?? 0;
            const eligible =
                (row.installmentPlanId ?? null) === null &&
                row.toAccountId === account.localId &&
                row.toCurrency === account.currency &&
                row.date >= since &&
                row.date <= until &&
                free > 0;
            return eligible
                ? [
                      {
                          date: row.date,
                          free,
                          fromAccountId: row.fromAccountId,
                          toAmount: row.toAmount,
                          transferId: row.localId,
                      },
                  ]
                : [];
        })
        .sort((a, b) => b.date - a.date || a.transferId.localeCompare(b.transferId, "en"));
}

export interface PlanBooks<Entry extends PlanEntry = PlanEntry> extends AllocationBooks {
    installments: readonly (Stored & { amount: number; dueDate: number; planId: string; sequence: number })[];
    outsidePayments: readonly (Stored & { amount: number; date: number; planId: string })[];
    transactions: readonly Entry[];
}

/** The live charges that count as an installment's fee: the ones on the plan's own account, in its currency. */
export const feesOf = <Entry extends PlanEntry>(
    entries: readonly Entry[],
    { accountId, currency, installmentId }: { accountId: string; currency: string; installmentId: string }
) =>
    live(entries).filter(
        (row) =>
            row.installmentId === installmentId &&
            !row.income &&
            row.accountId === accountId &&
            row.currency === currency
    );

/** Every live plan with what is left, in native's reading: only transfers still arriving on its account pay it. */
export function planStandings<Entry extends PlanEntry>(books: PlanBooks<Entry>, now: number) {
    const accounts = new Map(live(books.accounts).map((row) => [row.localId, row]));
    const entries = live(books.transactions);
    const purchases = new Map(entries.map((row) => [row.localId, row]));
    const feeEntries = entries.filter((row) => (row.installmentId ?? null) !== null);
    const allocated = effectiveAllocations(books).paidByPlan;
    return live(books.installmentPlans).flatMap((plan) => {
        const account = accounts.get(plan.accountId);
        if (!account) {
            return [];
        }
        const rows = live(books.installments)
            .filter((row) => row.planId === plan.localId)
            .map((row) => ({
                amount: row.amount,
                dueDate: new Date(row.dueDate),
                fee: feesOf(feeEntries, {
                    accountId: plan.accountId,
                    currency: account.currency,
                    installmentId: row.localId,
                }).reduce((sum, each) => sum + each.amount, 0),
                id: row.localId,
                sequence: row.sequence,
            }));
        const moved = live(books.transfers)
            .filter((row) => row.installmentPlanId === plan.localId && row.toAccountId === plan.accountId)
            .reduce((sum, row) => sum + row.toAmount, 0);
        const paid =
            live(books.outsidePayments)
                .filter((row) => row.planId === plan.localId)
                .reduce((sum, row) => sum + row.amount, moved) + (allocated.get(plan.localId) ?? 0);
        return [
            {
                account,
                plan,
                purchase: purchases.get(plan.transactionId) ?? null,
                rows,
                standing: planStanding(rows, paid, new Date(now), account.currency),
            },
        ];
    });
}

export interface ScheduleBooks {
    accounts: readonly { currency: string; localId: string }[];
    installmentPlans: readonly PlanStored[];
    installments: PlanBooks["installments"];
    transactions: readonly (Omit<PlanEntry, "installmentId"> & { amountUsd: number | null })[];
}

/** The installments each purchase counts by; none while the setting is off. */
export function schedulesOf(books: ScheduleBooks, installmentsByMonth: boolean): SchedulesByPurchase {
    const plans = installmentsByMonth ? live(books.installmentPlans) : [];
    if (plans.length === 0) {
        return COUNTED_WHOLE;
    }
    const currencyOf = new Map(books.accounts.map((account) => [account.localId, account.currency]));
    const bought = new Set(plans.map((plan) => plan.transactionId));
    return schedulesByPurchase(
        plans.flatMap((plan) => {
            const currency = currencyOf.get(plan.accountId);
            return currency === undefined ? [] : [{ currency, id: plan.localId, transactionId: plan.transactionId }];
        }),
        live(books.installments).map((row) => ({ ...row, dueDate: new Date(row.dueDate) })),
        live(books.transactions)
            .filter((row) => !row.income && bought.has(row.localId))
            .map((row) => ({ ...row, date: new Date(row.date), id: row.localId }))
    );
}
