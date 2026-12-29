import { decimalsFor } from "@outlayr/money/currency";
import { effectiveAllocations, planStandings } from "@outlayr/money/installment-books";
import { isoDay } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { InstallmentAllocationsDoc, TransfersDoc } from "./_generated/docs";
import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import installmentAllocationsTable from "./_generated/tables/installmentAllocations";
import installmentPlansTable from "./_generated/tables/installmentPlans";
import installmentsTable from "./_generated/tables/installments";
import outsidePaymentsTable from "./_generated/tables/outsidePayments";
import transactionsTable from "./_generated/tables/transactions";
import transfersTable from "./_generated/tables/transfers";
import { createId, handleErrors, managementError, requirePro } from "./lib/mcpManagement";
import { filedDay, isoTimestamp } from "./lib/mcpTimestamp";
import { seqCounter } from "./lib/syncGuards";
import { keyedLocalId, MCP_DEVICE_ID } from "./mcpEntries";
import { zoneOffset } from "./mcpLedger.impl";
import type { LinkInstallmentPaymentInput } from "./mcpManagement";
import spec from "./mcpManagement.spec";

type AllocationRow = Omit<InstallmentAllocationsDoc, "_id" | "_creationTime">;
type Books = Effect.Success<ReturnType<typeof installmentBooks>>;
/** Books that can also hold rows written in this call. */
export type StandingBooks = {
    readonly [Table in keyof Books]: readonly Omit<Books[Table][number], "_id" | "_creationTime">[];
};
type Requested = (typeof LinkInstallmentPaymentInput.installments.Type)[number];

export const sumMoney = (amounts: readonly number[], currency: string) =>
    roundMoney(
        amounts.reduce((sum, amount) => sum + amount, 0),
        decimalsFor(currency)
    );

export const installmentBooks = Effect.fn("McpInstallments.books")(function* installmentBooks(userId: string) {
    const reader = yield* DatabaseReader;
    const [accounts, installmentPlans, installments, outsidePayments, installmentAllocations, transfers, transactions] =
        yield* Effect.all(
            [
                reader
                    .table(accountsTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                reader
                    .table(installmentPlansTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                reader
                    .table(installmentsTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                reader
                    .table(outsidePaymentsTable)
                    .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                    .collect(),
                reader
                    .table(installmentAllocationsTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", userId))
                    .collect(),
                reader
                    .table(transfersTable)
                    .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                    .collect(),
                reader
                    .table(transactionsTable)
                    .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                    .collect(),
            ],
            { concurrency: "unbounded" }
        );
    return {
        accounts,
        installmentAllocations,
        installmentPlans,
        installments,
        outsidePayments,
        transactions,
        transfers,
    };
});

export function installmentStandings(books: StandingBooks, { now, offsetAt }: { now: number; offsetAt: OffsetAt }) {
    const versions = new Map(books.installmentPlans.map((row) => [row.localId, row.seq]));
    // Deleted installments count too, or taking off the newest one would put the version back.
    for (const row of books.installments) {
        versions.set(row.planId, Math.max(row.seq, versions.get(row.planId) ?? 0));
    }
    const planOf = new Map(books.installments.map((row) => [row.localId, row.planId]));
    for (const row of books.transactions) {
        const planId = row.deletedAt === null && row.installmentId != null ? planOf.get(row.installmentId) : undefined;
        if (planId !== undefined) {
            versions.set(planId, Math.max(row.seq, versions.get(planId) ?? 0));
        }
    }
    const accountNames = new Map(books.accounts.map((row) => [row.localId, row.name]));
    const dayOf = (at: number) => isoDay(at, offsetAt(at));
    const plans = planStandings(books, now).map(({ account, plan, purchase, standing }) => ({
        purchasedAt: purchase?.date ?? null,
        rows: standing.rows,
        view: {
            account: accountNames.get(account.localId) ?? "",
            accountId: account.localId,
            currency: account.currency,
            id: plan.localId,
            installments: standing.rows.map((each) => {
                const dueDate = dayOf(each.row.dueDate.getTime());
                return {
                    amount: each.owed,
                    dueDate,
                    fee: each.row.fee,
                    id: each.row.id,
                    overdue: each.status !== "paid" && dueDate < dayOf(now),
                    paid: each.covered,
                    remaining: each.remaining,
                    status: each.status,
                    upfront: each.row.sequence === 0,
                };
            }),
            name: purchase?.note.trim() ?? "",
            paid: standing.paid,
            // Interest makes the installments add up to more, and a price in another currency compares with nothing.
            priceDifference:
                purchase && (purchase.currency ?? account.currency) === account.currency
                    ? sumMoney([...standing.rows.map((each) => each.row.amount), -purchase.amount], account.currency)
                    : null,
            purchaseDate: purchase ? dayOf(purchase.date) : null,
            purchaseId: purchase?.localId ?? null,
            remaining: standing.remaining,
            total: standing.scheduled,
            version: Math.max(versions.get(plan.localId) ?? 0, purchase?.seq ?? 0),
        },
    }));
    return { freeByTransfer: effectiveAllocations(books).freeByTransfer, plans };
}

type Plan = ReturnType<typeof installmentStandings>["plans"][number];

/** Why the app would not offer this payment for the plan, or null when it would. */
function paymentProblem(payment: TransfersDoc, plan: Plan, now: number) {
    if ((payment.installmentPlanId ?? null) !== null) {
        return "This payment was already recorded for an installment plan.";
    }
    if (payment.toAccountId !== plan.view.accountId || payment.toCurrency !== plan.view.currency) {
        return `This payment did not go to ${plan.view.account}, the account this plan is owed on.`;
    }
    if (payment.date > now) {
        return "This payment has not happened yet.";
    }
    if (plan.purchasedAt !== null && payment.date < plan.purchasedAt) {
        return "This payment was made before the purchase.";
    }
    return null;
}

export const listInstallments = FunctionImpl.make(spec, "listInstallments", ({ includePaid, user: { userId } }) =>
    Effect.gen(function* run() {
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);
        const books = yield* installmentBooks(userId);
        const { freeByTransfer, plans } = installmentStandings(books, { now, offsetAt });
        const unpaid = plans.filter((plan) => plan.view.remaining > 0);
        const accountNames = new Map(books.accounts.map((row) => [row.localId, row.name]));
        return {
            payments: books.transfers
                .flatMap((row) => {
                    const available = freeByTransfer.get(row.localId) ?? 0;
                    const planIds = unpaid
                        .filter((plan) => paymentProblem(row, plan, now) === null)
                        .map((plan) => plan.view.id);
                    return available > 0 && planIds.length > 0
                        ? [
                              {
                                  amount: row.toAmount,
                                  available,
                                  currency: row.toCurrency,
                                  date: filedDay(row, offsetAt),
                                  from: accountNames.get(row.fromAccountId) ?? null,
                                  id: row.localId,
                                  note: row.note,
                                  planIds,
                                  timestamp: isoTimestamp(row.date),
                              },
                          ]
                        : [];
                })
                .toReversed(),
            plans: (includePaid === true ? plans : unpaid).map((plan) => plan.view),
        };
    }).pipe(Effect.orDie)
);

// A link stores one amount per plan and the oldest unpaid installment takes it first, so a request that skips one
// would mark a different installment than the caller named.
const planShare = Effect.fn("McpInstallments.planShare")(function* planShare(
    { view }: Plan,
    requested: readonly Requested[]
) {
    const wanted = new Map(requested.map((row) => [row.installmentId, row.amount]));
    const unpaid = view.installments.filter((row) => row.remaining > 0);
    if (requested.some((row) => !unpaid.some((each) => each.id === row.installmentId))) {
        return yield* managementError("An installment is already paid or was deleted. Read list_installments again.");
    }
    const amounts: number[] = [];
    for (const [index, row] of unpaid.slice(0, wanted.size).entries()) {
        if (!wanted.has(row.id)) {
            return yield* managementError(
                `Payments cover the oldest unpaid installment first. Include the one due ${row.dueDate} (${row.id}).`
            );
        }
        const asked = wanted.get(row.id) ?? row.remaining;
        const amount = Number.isFinite(asked) ? roundMoney(asked, decimalsFor(view.currency)) : 0;
        if (amount <= 0 || amount > row.remaining) {
            return yield* managementError(
                `The amount for the installment due ${row.dueDate} must be above 0 and at most ${row.remaining} ${view.currency}.`
            );
        }
        if (amount < row.remaining && index < wanted.size - 1) {
            return yield* managementError(
                `Cover the installment due ${row.dueDate} in full before linking to a later one.`
            );
        }
        amounts.push(amount);
    }
    return sumMoney(amounts, view.currency);
});

export const linkInstallmentPayment = FunctionImpl.make(spec, "linkInstallmentPayment", (args) =>
    Effect.gen(function* run() {
        const {
            installments: requested,
            paymentId,
            user: { userId },
        } = args;
        yield* requirePro(userId);
        if (requested.length === 0 || new Set(requested.map((row) => row.installmentId)).size !== requested.length) {
            return yield* managementError("Name at least one installment, each only once.");
        }
        const requestId = yield* createId(userId, "installment-payment", args.idempotencyKey, [
            paymentId,
            ...requested
                .toSorted((a, b) => a.installmentId.localeCompare(b.installmentId, "en"))
                .flatMap((row) => [row.installmentId, row.amount ?? null]),
        ]);
        const now = yield* Clock.currentTimeMillis;
        const clock = { now, offsetAt: yield* zoneOffset(userId, now) };
        const books = yield* installmentBooks(userId);
        const byPlan = new Map<string, Requested[]>();
        for (const row of requested) {
            // A deleted installment still names its plan, so a retry finds the link it already saved.
            const planId = books.installments.find((each) => each.localId === row.installmentId)?.planId;
            if (planId === undefined) {
                return yield* managementError("Installment not found.");
            }
            byPlan.set(planId, [...(byPlan.get(planId) ?? []), row]);
        }
        const rowIds = new Map<string, string>();
        for (const planId of byPlan.keys()) {
            rowIds.set(planId, yield* keyedLocalId(userId, `${requestId}:${planId}`));
        }
        const result = (rows: readonly AllocationRow[], allocations: readonly AllocationRow[]) => {
            const { freeByTransfer, plans } = installmentStandings(
                { ...books, installmentAllocations: allocations },
                clock
            );
            return {
                available: freeByTransfer.get(paymentId) ?? 0,
                linked: rows.map((row) => ({ amount: row.amount, planId: row.planId })),
                paymentId,
                plans: plans.filter((plan) => byPlan.has(plan.view.id)).map((plan) => plan.view),
            };
        };

        const savedIds = new Set(rowIds.values());
        const saved = books.installmentAllocations.filter((row) => savedIds.has(row.localId));
        if (saved.length > 0) {
            return saved.some((row) => row.deletedAt !== null)
                ? yield* managementError("The link saved with this idempotency key was removed.")
                : result(saved, books.installmentAllocations);
        }

        const payment = books.transfers.find((row) => row.localId === paymentId);
        if (!payment) {
            return yield* managementError("Payment not found.");
        }
        const { freeByTransfer, plans } = installmentStandings(books, clock);
        const counter = yield* seqCounter(userId);
        const rows: AllocationRow[] = [];
        for (const [planId, localId] of rowIds) {
            const plan = plans.find((each) => each.view.id === planId);
            if (!plan) {
                return yield* managementError("Installment not found.");
            }
            const problem = paymentProblem(payment, plan, now);
            if (problem !== null) {
                return yield* managementError(problem);
            }
            rows.push({
                amount: yield* planShare(plan, byPlan.get(planId) ?? []),
                dateCreated: now,
                deletedAt: null,
                deviceId: MCP_DEVICE_ID,
                localId,
                planId,
                seq: counter.nextSeq + rows.length,
                transferId: paymentId,
                updatedAt: now,
                userId,
            });
        }
        const available = freeByTransfer.get(paymentId) ?? 0;
        const total = sumMoney(
            rows.map((row) => row.amount),
            payment.toCurrency
        );
        if (total > available) {
            return yield* managementError(
                `This payment has ${available} ${payment.toCurrency} left to link, less than the ${total} ${payment.toCurrency} asked for.`
            );
        }
        const writer = yield* DatabaseWriter;
        for (const row of rows) {
            yield* writer.table(installmentAllocationsTable).insert(row);
        }
        yield* counter.advanceTo(counter.nextSeq + rows.length);
        return result(rows, [...books.installmentAllocations, ...rows]);
    }).pipe(handleErrors, Effect.orDie)
);
