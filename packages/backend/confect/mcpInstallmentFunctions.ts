import { decimalsFor } from "@outlayr/money/currency";
import { installmentAllocations } from "@outlayr/money/installment-allocations";
import { planStanding } from "@outlayr/money/installments";
import { isoDay } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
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
import { seqCounter } from "./lib/syncGuards";
import { keyedLocalId, MCP_DEVICE_ID } from "./mcpEntries";
import { zoneOffset } from "./mcpLedger.impl";
import type { LinkInstallmentPaymentInput } from "./mcpManagement";
import spec from "./mcpManagement.spec";

type AllocationRow = Omit<InstallmentAllocationsDoc, "_id" | "_creationTime">;
type Books = Effect.Success<ReturnType<typeof installmentBooks>>;
type Requested = (typeof LinkInstallmentPaymentInput.installments.Type)[number];

const instant = (at: number) => DateTime.toDate(DateTime.makeUnsafe(at));

const sumMoney = (amounts: readonly number[], currency: string) =>
    roundMoney(
        amounts.reduce((sum, amount) => sum + amount, 0),
        decimalsFor(currency)
    );

const installmentBooks = Effect.fn("McpInstallments.books")(function* installmentBooks(userId: string) {
    const reader = yield* DatabaseReader;
    const [accounts, plans, installments, outsidePayments, allocations, transfers, transactions] = yield* Effect.all(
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
    return { accounts, allocations, installments, outsidePayments, plans, transactions, transfers };
});

function installmentStandings(
    books: Books,
    allocations: readonly AllocationRow[],
    { now, offsetAt }: { now: number; offsetAt: OffsetAt }
) {
    const accounts = new Map(books.accounts.filter((row) => row.deletedAt === null).map((row) => [row.localId, row]));
    const fees = books.transactions.filter((row) => row.installmentId != null && !row.income);
    const dayOf = (at: number) => isoDay(at, offsetAt(at));
    const { freeByTransfer, paidByPlan } = installmentAllocations(
        books.plans.map((plan) => ({
            accountId: plan.accountId,
            currency: accounts.get(plan.accountId)?.currency,
            deletedAt: plan.deletedAt === null ? null : instant(plan.deletedAt),
            id: plan.localId,
        })),
        books.transfers.map((row) => ({
            date: instant(row.date),
            fromAccountId: row.fromAccountId,
            id: row.localId,
            installmentPlanId: row.installmentPlanId ?? null,
            toAccountId: row.toAccountId,
            toAmount: row.toAmount,
            toCurrency: row.toCurrency,
        })),
        allocations.map((row) => ({
            amount: row.amount,
            dateCreated: instant(row.dateCreated),
            deletedAt: row.deletedAt === null ? null : instant(row.deletedAt),
            id: row.localId,
            planId: row.planId,
            transferId: row.transferId,
        }))
    );
    const plans = books.plans.flatMap((plan) => {
        const account = accounts.get(plan.accountId);
        if (plan.deletedAt !== null || !account) {
            return [];
        }
        const { currency } = account;
        const purchase = books.transactions.find((row) => row.localId === plan.transactionId);
        const rows = books.installments
            .filter((row) => row.deletedAt === null && row.planId === plan.localId)
            .map((row) => ({
                amount: row.amount,
                dueDate: instant(row.dueDate),
                fee: sumMoney(
                    fees
                        .filter(
                            (fee) =>
                                fee.installmentId === row.localId &&
                                fee.accountId === plan.accountId &&
                                fee.currency === currency
                        )
                        .map((fee) => fee.amount),
                    currency
                ),
                id: row.localId,
                sequence: row.sequence,
            }));
        // Unrounded, as the apps pass it: planStanding rounds once.
        const paid = [
            ...books.transfers
                .filter((row) => row.installmentPlanId === plan.localId && row.toAccountId === plan.accountId)
                .map((row) => row.toAmount),
            ...books.outsidePayments.filter((row) => row.planId === plan.localId).map((row) => row.amount),
            paidByPlan.get(plan.localId) ?? 0,
        ].reduce((sum, amount) => sum + amount, 0);
        const standing = planStanding(rows, paid, instant(now), currency);
        return [
            {
                purchasedAt: purchase?.date ?? null,
                view: {
                    account: account.name,
                    accountId: account.localId,
                    currency,
                    id: plan.localId,
                    installments: standing.rows.map((each) => {
                        const dueDate = dayOf(each.row.dueDate.getTime());
                        return {
                            amount: each.owed,
                            dueDate,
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
                    purchaseDate: purchase ? dayOf(purchase.date) : null,
                    remaining: standing.remaining,
                    total: standing.scheduled,
                },
            },
        ];
    });
    return { freeByTransfer, plans };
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

export const listInstallments = FunctionImpl.make(spec, "listInstallments", ({ user: { userId } }) =>
    Effect.gen(function* run() {
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);
        const books = yield* installmentBooks(userId);
        const { freeByTransfer, plans } = installmentStandings(books, books.allocations, { now, offsetAt });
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
                                  date: isoDay(row.date, offsetAt(row.date)),
                                  from: accountNames.get(row.fromAccountId) ?? null,
                                  id: row.localId,
                                  note: row.note,
                                  planIds,
                              },
                          ]
                        : [];
                })
                .toReversed(),
            plans: unpaid.map((plan) => plan.view),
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
            const { freeByTransfer, plans } = installmentStandings(books, allocations, clock);
            return {
                available: freeByTransfer.get(paymentId) ?? 0,
                linked: rows.map((row) => ({ amount: row.amount, planId: row.planId })),
                paymentId,
                plans: plans.filter((plan) => byPlan.has(plan.view.id)).map((plan) => plan.view),
            };
        };

        const savedIds = new Set(rowIds.values());
        const saved = books.allocations.filter((row) => savedIds.has(row.localId));
        if (saved.length > 0) {
            return saved.some((row) => row.deletedAt !== null)
                ? yield* managementError("The link saved with this idempotency key was removed.")
                : result(saved, books.allocations);
        }

        const payment = books.transfers.find((row) => row.localId === paymentId);
        if (!payment) {
            return yield* managementError("Payment not found.");
        }
        const { freeByTransfer, plans } = installmentStandings(books, books.allocations, clock);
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
        return result(rows, [...books.allocations, ...rows]);
    }).pipe(handleErrors, Effect.orDie)
);
