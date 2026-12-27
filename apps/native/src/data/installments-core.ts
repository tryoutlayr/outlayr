import { toAccountKind } from "@outlayr/money/account-kind";
import { canonicalUsd } from "@outlayr/money/canonical-usd";
import { decimalsFor, isUsdValued } from "@outlayr/money/currency";
import { utcDateString } from "@outlayr/money/dates";
import { installmentAllocations as effectiveAllocations } from "@outlayr/money/installment-allocations";
import { draftSchedule, paidBeforeCount } from "@outlayr/money/installment-draft";
import type { InstallmentDraft } from "@outlayr/money/installment-draft";
import { editedPlan, planLayout, totalAfter } from "@outlayr/money/installment-edit";
import type { EditedPlan, PlanEditProblem, PlanLayout } from "@outlayr/money/installment-edit";
import { planStanding } from "@outlayr/money/installments";
import type { InstallmentStanding, PlanStanding, ScheduledInstallment } from "@outlayr/money/installments";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@/db/client";
import {
    accounts,
    installmentAllocations,
    installmentPlans,
    installments,
    outsidePayments,
    transactions,
    transfers,
} from "@/db/schema";
import { transaction } from "@/db/transaction";
import { newId } from "@/domain/ids";
import { roundToMinorUnits } from "@/domain/money";
import { orderName } from "@/domain/order-name";
import { translateNow } from "@/i18n/runtime";

import { getAccountById } from "./accounts-core";
import { feeCategoryFor } from "./card-fees-core";
import { kept, NO_PENDING_DELETES, tombstone } from "./deletion-plan";
import type { PendingDeletes } from "./deletion-plan";
import { frozenUsdAmount } from "./frozen-usd";
import { ledgerZoneOf } from "./ledger-zone";
import { localRateLookup } from "./rates";
import { restoreStamp } from "./sync-engine-core";
import { getTransactionById, transactionsRepo } from "./transactions-core";
import type { CreateOptions, Transaction, TransactionInput } from "./transactions-core";
import { stageTransfer } from "./transfers-core";

const toMinorUnits = (amount: number, currency: string) => Math.round(amount * 10 ** decimalsFor(currency));

// `amount` is what ARRIVES on the liability, in its currency; `fromAmount` is what left the source, in its own.
export interface PaymentSource {
    exchangeRate: number | null;
    exchangeRateType: string | null;
    fromAccountId: string;
    fromAmount: number;
    fromCurrency: string;
    note?: string;
}

export type InstallmentOrderInput<E = never> = {
    inSameTransaction?: (transactionId: string) => Effect.Effect<void, E>;
    purchase: TransactionInput & { accountId: string };
    /** Required with an upfront row (sequence 0): its source account, or null when paid outside Outlayr. */
    upfront?: PaymentSource | null;
} & (
    | { draft: InstallmentDraft; price: number }
    | { installmentsPaidOutside?: number; schedule: readonly ScheduledInstallment[] }
);

export type InstallmentOrderSource<E = never> =
    | InstallmentOrderInput<E>
    | ((zone: LedgerZone) => InstallmentOrderInput<E> | null);

export interface InstallmentFeeInput {
    amount: number;
    date?: Date;
    installmentId: string;
}

export interface InstallmentPaymentInput {
    /** In the plan's currency. */
    amount: number;
    date: Date;
    planId: string;
    /** `null` records it as paid outside Outlayr: nothing leaves an account. */
    source: PaymentSource | null;
}

export interface InstallmentAllocationInput {
    /** In the plan's account currency. */
    amount: number;
    planId: string;
    transferId: string;
}

const InstallmentsOperation = Schema.Literals([
    "add-fee",
    "apply-allocations",
    "create-order",
    "delete-installment",
    "delete-outside-payment",
    "delete-plan",
    "delete-purchase",
    "remove-fee",
    "record-payment",
    "update-installment",
    "update-purchase",
]);

const InstallmentRejection = Schema.Literals([
    "all-paid",
    "allocation-not-positive",
    "allocation-too-large",
    "allocation-transfer-invalid",
    "bad-paid-outside",
    "count-below-paid",
    "due-before-paid",
    "empty-schedule",
    "fee-not-positive",
    "installment-missing",
    "installment-not-positive",
    "missing-upfront-source",
    "no-outside-row",
    "no-rate",
    "not-expense",
    "not-liability",
    "nothing-left",
    "payment-not-positive",
    "plan-missing",
    "price-below-paid",
]);

const REJECTION_TEXT: Record<typeof InstallmentRejection.Type, string> = {
    "all-paid": "Every installment is paid, so the rest of the price needs another one",
    "allocation-not-positive": "An allocation must be positive",
    "allocation-too-large": "An allocation is larger than what the transfer has free",
    "allocation-transfer-invalid": "The transfer is deleted, tagged or arriving on another account",
    "bad-paid-outside": "Installments paid outside must be a whole number within the schedule",
    "count-below-paid": "An order cannot have fewer installments than are already paid",
    "due-before-paid": "A pending installment cannot be due before a paid one",
    "empty-schedule": "An installment order needs positive installments",
    "fee-not-positive": "A late fee must be positive",
    "installment-missing": "The installment no longer exists",
    "installment-not-positive": "An installment must be positive",
    "missing-upfront-source": "An upfront payment needs the account it was paid from, or null when paid outside",
    "no-outside-row": "No outside payment to record",
    "no-rate": "There is no exchange rate to price the installments with",
    "not-expense": "An installment purchase is an expense",
    "not-liability": "Installments are only allowed on liability accounts",
    "nothing-left": "The price leaves nothing for the pending installments",
    "payment-not-positive": "A payment must be positive",
    "plan-missing": "The installment order no longer exists",
    "price-below-paid": "The price cannot be lower than what is already paid",
};

export class InstallmentsError extends Schema.TaggedError<InstallmentsError>()("InstallmentsError", {
    cause: Schema.optional(Schema.Defect()),
    operation: InstallmentsOperation,
    reason: Schema.optional(InstallmentRejection),
}) {
    override get message(): string {
        return this.reason === undefined ? `Installments ${this.operation} failed` : REJECTION_TEXT[this.reason];
    }
}

const query = <A>(operation: typeof InstallmentsOperation.Type, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new InstallmentsError({ cause, operation }), try: run });

const read = <A>(operation: typeof InstallmentsOperation.Type, run: () => A) =>
    Effect.try({ catch: (cause) => new InstallmentsError({ cause, operation }), try: run });

const liabilityAccount = Effect.fn("Installments.liabilityAccount")(function* liabilityAccount(
    operation: typeof InstallmentsOperation.Type,
    db: Database,
    accountId: string
) {
    const account = yield* read(operation, () => getAccountById(db, accountId));
    if (!account || toAccountKind(account.kind) !== "liability") {
        return yield* new InstallmentsError({ operation, reason: "not-liability" });
    }
    return account;
});

const livePlan = Effect.fn("Installments.livePlan")(function* livePlan(
    operation: typeof InstallmentsOperation.Type,
    db: Database,
    planId: string
) {
    const [plan] = yield* read(operation, () =>
        db
            .select()
            .from(installmentPlans)
            .where(and(eq(installmentPlans.id, planId), isNull(installmentPlans.deletedAt)))
            .limit(1)
            .all()
    );
    if (!plan) {
        return yield* new InstallmentsError({ operation, reason: "plan-missing" });
    }
    return plan;
});

const liveInstallment = Effect.fn("Installments.liveInstallment")(function* liveInstallment(
    operation: typeof InstallmentsOperation.Type,
    db: Database,
    installmentId: string
) {
    const [found] = yield* read(operation, () =>
        db
            .select({ plan: installmentPlans })
            .from(installments)
            .innerJoin(installmentPlans, eq(installmentPlans.id, installments.planId))
            .where(
                and(
                    eq(installments.id, installmentId),
                    isNull(installments.deletedAt),
                    isNull(installmentPlans.deletedAt)
                )
            )
            .limit(1)
            .all()
    );
    if (!found) {
        return yield* new InstallmentsError({ operation, reason: "installment-missing" });
    }
    return found.plan;
});

function liveFees(db: Database, installmentId: string) {
    return db
        .select({ date: transactions.date, id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.installmentId, installmentId), isNull(transactions.deletedAt)))
        .orderBy(desc(transactions.date))
        .all();
}

const tombstoneFees = Effect.fn("Installments.tombstoneFees")(function* tombstoneFees(
    operation: typeof InstallmentsOperation.Type,
    db: Database,
    ids: readonly string[],
    now: Date
) {
    if (ids.length > 0) {
        yield* query(operation, () =>
            db
                .update(transactions)
                .set({ deletedAt: now, updatedAt: now })
                .where(and(inArray(transactions.id, [...ids]), isNull(transactions.deletedAt)))
        );
    }
});

function paymentTransfer(
    planId: string,
    accountId: string,
    currency: string,
    payment: {
        amount: number;
        date: Date;
        source: PaymentSource;
    }
) {
    return {
        date: payment.date,
        exchangeRate: payment.source.exchangeRate,
        exchangeRateType: payment.source.exchangeRateType,
        fromAccountId: payment.source.fromAccountId,
        fromAmount: payment.source.fromAmount,
        fromCurrency: payment.source.fromCurrency,
        installmentPlanId: planId,
        note: payment.source.note,
        toAccountId: accountId,
        toAmount: payment.amount,
        toCurrency: currency,
    };
}

// Valued before any transaction opens, as `stageTransfer` does.
const outsideRows = (
    db: Database,
    planId: string,
    currency: string,
    payments: readonly { amount: number; date: Date }[],
    now: Date
) =>
    Effect.all(
        payments.map(({ amount, date }) =>
            frozenUsdAmount(db, amount, currency, date).pipe(
                Effect.map((amountUsd) => ({
                    amount,
                    amountUsd,
                    date,
                    id: newId(),
                    planId,
                    updatedAt: now,
                }))
            )
        ),
        { concurrency: "unbounded" }
    );

const deleteInstallment = Effect.fn("Installments.deleteInstallment")(function* deleteInstallment(
    db: Database,
    id: string,
    now: Date = new Date()
) {
    yield* query("delete-installment", () =>
        db
            .update(installments)
            .set({ deletedAt: now, updatedAt: now })
            .where(and(eq(installments.id, id), isNull(installments.deletedAt)))
    );
});

interface InstallmentPatch {
    amount?: number;
    dueDate?: Date;
}

const updateInstallmentInTransaction = Effect.fn("Installments.updateInstallmentInTransaction")(
    function* updateInstallment(db: Database, id: string, patch: InstallmentPatch, at?: Date) {
        const now = at ?? (yield* DateTime.nowAsDate);
        if (patch.amount !== undefined && !(patch.amount > 0)) {
            return yield* new InstallmentsError({
                operation: "update-installment",
                reason: "installment-not-positive",
            });
        }
        const dueDate = patch.dueDate && zonedCalendar(yield* ledgerZoneOf(db)).startOfDay(patch.dueDate);
        yield* query("update-installment", () =>
            db
                .update(installments)
                .set({
                    ...(patch.amount !== undefined && { amount: patch.amount }),
                    dueDate,
                    updatedAt: now,
                })
                .where(and(eq(installments.id, id), isNull(installments.deletedAt)))
        );
    }
);

const REFUSED = {
    "all-paid": "all-paid",
    "count-below-paid": "count-below-paid",
    "due-before-paid": "due-before-paid",
    "nothing-left": "nothing-left",
    "price-below-paid": "price-below-paid",
} as const satisfies Record<PlanEditProblem["kind"], typeof InstallmentRejection.Type>;

/** The plan's total after its purchase changed, repriced only when the purchase moved to another currency. */
const followedTotal = Effect.fn("Installments.followedTotal")(function* followedTotal(
    db: Database,
    { plan, standing }: PlanWithStanding,
    previous: Transaction,
    current: Transaction
) {
    if (current.currency === previous.currency) {
        const from = { amount: previous.amount, currency: previous.currency ?? plan.currency };
        return totalAfter(standing.rows, from, current.amount, plan.currency);
    }
    if (current.currency === plan.currency) {
        return current.amount;
    }
    const failed = new InstallmentsError({ operation: "update-purchase", reason: "no-rate" });
    if (current.amountUsd === null) {
        return yield* failed;
    }
    if (isUsdValued(plan.currency)) {
        return roundToMinorUnits(current.amountUsd, plan.currency);
    }
    const day = utcDateString(current.date.getTime());
    const quote = yield* localRateLookup(db)(plan.currency, "official", day).pipe(
        Effect.mapError((cause) => new InstallmentsError({ cause, operation: "update-purchase" }))
    );
    return quote === null ? yield* failed : roundToMinorUnits(current.amountUsd * quote.rate, plan.currency);
});

const writeEditedPlan = Effect.fn("Installments.writeEditedPlan")(function* writeEditedPlan(
    db: Database,
    planId: string,
    { dropped, feesTo, rows }: EditedPlan
) {
    const now = yield* DateTime.nowAsDate;
    const calendar = zonedCalendar(yield* ledgerZoneOf(db));
    const ids = rows.map((row) => row.id);
    const stored = yield* read("update-purchase", () =>
        db.select().from(installments).where(inArray(installments.id, ids)).all()
    );
    const storedById = new Map(stored.map((row) => [row.id, row]));
    for (const row of rows) {
        const existing = storedById.get(row.id);
        const values = { amount: row.amount, dueDate: calendar.startOfDay(row.dueDate), updatedAt: now };
        if (existing === undefined) {
            yield* query("update-purchase", () =>
                db
                    .insert(installments)
                    .values({ ...values, id: row.id, planId, restoredAt: now, sequence: row.sequence })
            );
            continue;
        }
        // Every row opens a new era, the paid ones too: a peer that had not seen this edit holds amounts and deletes
        // from the old schedule, and one of them landing among these would stop the plan adding up to its price.
        yield* query("update-purchase", () =>
            db
                .update(installments)
                .set({ ...values, deletedAt: null, restoredAt: restoreStamp(existing, now) })
                .where(eq(installments.id, row.id))
        );
    }
    if (dropped.length === 0) {
        return;
    }
    yield* query("update-purchase", () =>
        db
            .update(transactions)
            .set({ installmentId: feesTo, updatedAt: now })
            .where(and(inArray(transactions.installmentId, dropped), isNull(transactions.deletedAt)))
    );
    yield* query("update-purchase", () =>
        db.update(installments).set({ deletedAt: now, updatedAt: now }).where(inArray(installments.id, dropped))
    );
});

export const installmentsRepo = {
    addFee: Effect.fn("Installments.addFee")(function* addFee(db: Database, input: InstallmentFeeInput) {
        if (!(input.amount > 0)) {
            return yield* new InstallmentsError({ operation: "add-fee", reason: "fee-not-positive" });
        }
        const plan = yield* liveInstallment("add-fee", db, input.installmentId);
        const account = yield* liabilityAccount("add-fee", db, plan.accountId);
        const [current, ...extra] = yield* read("add-fee", () => liveFees(db, input.installmentId));
        const now = yield* DateTime.nowAsDate;
        const date = input.date ?? current?.date ?? now;
        const id = current?.id ?? newId();
        yield* transaction(
            db,
            Effect.gen(function* write() {
                const calendar = zonedCalendar(yield* ledgerZoneOf(db));
                const values = {
                    ...(yield* canonicalUsd(localRateLookup(db), {
                        amount: input.amount,
                        currency: account.currency,
                        date,
                        displayCurrency: account.currency,
                    }).pipe(Effect.mapError((cause) => new InstallmentsError({ cause, operation: "add-fee" })))),
                    accountId: account.id,
                    amount: input.amount,
                    currency: account.currency,
                    date,
                    day: calendar.startOfDay(date),
                    installmentId: input.installmentId,
                    month: calendar.firstOfMonth(date),
                    updatedAt: now,
                };
                if (current) {
                    yield* query("add-fee", () =>
                        db.update(transactions).set(values).where(eq(transactions.id, current.id))
                    );
                } else {
                    const [purchase] = yield* read("add-fee", () =>
                        db
                            .select({ categoryId: transactions.categoryId, note: transactions.note })
                            .from(transactions)
                            .where(eq(transactions.id, plan.transactionId))
                            .limit(1)
                            .all()
                    );
                    const categoryId = yield* read("add-fee", () => feeCategoryFor(db, purchase?.categoryId ?? null));
                    yield* query("add-fee", () =>
                        db.insert(transactions).values({
                            ...values,
                            categoryId,
                            id,
                            income: false,
                            note: translateNow("installments.fee.note", {
                                order: orderName(translateNow, purchase ?? null),
                            }),
                        })
                    );
                }
                yield* tombstoneFees(
                    "add-fee",
                    db,
                    extra.map((fee) => fee.id),
                    now
                );
            }),
            (cause) => new InstallmentsError({ cause, operation: "add-fee" })
        );
        return id;
    }),

    createOrder: Effect.fn("Installments.createOrder")(
        function* createOrder<E = never>(db: Database, source: InstallmentOrderSource<E>) {
            const zone = yield* ledgerZoneOf(db);
            const input = "purchase" in source ? source : source(zone);
            if (!input) {
                return yield* new InstallmentsError({ operation: "create-order", reason: "empty-schedule" });
            }
            const { purchase } = input;
            const account = yield* liabilityAccount("create-order", db, purchase.accountId);
            if (purchase.income) {
                return yield* new InstallmentsError({ operation: "create-order", reason: "not-expense" });
            }
            const schedule =
                "draft" in input
                    ? draftSchedule(input.draft, input.price, purchase.date, account.currency, zone)
                    : input.schedule;
            if (schedule === null || schedule.length === 0 || schedule.some((row) => !(row.amount > 0))) {
                return yield* new InstallmentsError({ operation: "create-order", reason: "empty-schedule" });
            }
            const calendar = zonedCalendar(zone);
            const planId = newId();
            const now = yield* DateTime.nowAsDate;
            const upfrontRow = schedule.find((row) => row.sequence === 0);
            const paidOutside =
                "draft" in input
                    ? paidBeforeCount(input.draft, schedule, now, zone)
                    : (input.installmentsPaidOutside ?? 0);
            const cuotas = schedule.filter((row) => row.sequence > 0).sort((a, b) => a.sequence - b.sequence);
            if (!(Number.isInteger(paidOutside) && paidOutside >= 0 && paidOutside <= cuotas.length)) {
                return yield* new InstallmentsError({ operation: "create-order", reason: "bad-paid-outside" });
            }
            if (upfrontRow && input.upfront === undefined) {
                return yield* new InstallmentsError({ operation: "create-order", reason: "missing-upfront-source" });
            }
            const outside = yield* outsideRows(
                db,
                planId,
                account.currency,
                [
                    ...(upfrontRow && input.upfront === null
                        ? [{ amount: upfrontRow.amount, date: purchase.date }]
                        : []),
                    ...cuotas.slice(0, paidOutside).map((row) => ({
                        amount: row.amount,
                        date: DateTime.toDate(
                            DateTime.makeUnsafe(Math.min(calendar.startOfDay(row.dueDate).getTime(), now.getTime()))
                        ),
                    })),
                ],
                now
            );
            const upfront =
                upfrontRow && input.upfront
                    ? yield* stageTransfer(
                          db,
                          paymentTransfer(planId, account.id, account.currency, {
                              amount: upfrontRow.amount,
                              date: purchase.date,
                              source: input.upfront,
                          })
                      )
                    : null;

            const purchaseId = yield* transactionsRepo.createInTransaction(db, purchase, {
                inSameTransaction: Effect.fn("Installments.createOrderRows")(function* createOrderRows(transactionId) {
                    yield* query("create-order", () =>
                        db.insert(installmentPlans).values({
                            accountId: account.id,
                            dateCreated: now,
                            id: planId,
                            transactionId,
                            updatedAt: now,
                        })
                    );
                    yield* query("create-order", () =>
                        db.insert(installments).values(
                            schedule.map((row) => ({
                                amount: row.amount,
                                dueDate: calendar.startOfDay(row.dueDate),
                                id: newId(),
                                planId,
                                sequence: row.sequence,
                                updatedAt: now,
                            }))
                        )
                    );
                    if (outside.length > 0) {
                        yield* query("create-order", () => db.insert(outsidePayments).values(outside));
                    }
                    if (upfront) {
                        yield* upfront.write;
                    }
                    if (input.inSameTransaction) {
                        yield* input.inSameTransaction(transactionId);
                    }
                }),
            });
            return { paidOutside, planId, transactionId: purchaseId };
        },
        (effect, db) => transaction(db, effect, (cause) => new InstallmentsError({ cause, operation: "create-order" }))
    ),

    deleteInstallment,

    deleteOutsidePayment: Effect.fn("Installments.deleteOutsidePayment")(function* deleteOutsidePayment(
        db: Database,
        id: string,
        now: Date = new Date()
    ) {
        yield* query("delete-outside-payment", () =>
            db
                .update(outsidePayments)
                .set({ deletedAt: now, updatedAt: now })
                .where(and(eq(outsidePayments.id, id), isNull(outsidePayments.deletedAt)))
        );
    }),

    deletePurchase: Effect.fn("Installments.deletePurchase")(function* deletePurchase(
        db: Database,
        planId: string,
        now: Date = new Date()
    ) {
        yield* transaction(
            db,
            tombstone(db, "purchase", planId, now),
            (cause) => new InstallmentsError({ cause, operation: "delete-purchase" })
        );
    }),

    // Rows its payments cover stay and a partly paid one is trimmed, so the liability's balance doesn't move. An order
    // with nothing paid goes entirely, its transfers left as plain ones.
    deletePlan: Effect.fn("Installments.deletePlan")(function* deletePlan(db: Database, planId: string, at?: Date) {
        const now = at ?? (yield* DateTime.nowAsDate);
        return yield* transaction(
            db,
            Effect.gen(function* write() {
                const zone = yield* ledgerZoneOf(db);
                const entry = (yield* read("delete-plan", () => readPlans(db, now, undefined, zone))).find(
                    ({ plan }) => plan.id === planId
                );
                if (!entry) {
                    return false;
                }
                if (entry.standing.paid === 0) {
                    yield* tombstone(db, "plan", planId, now);
                    return true;
                }
                yield* Effect.all(
                    entry.standing.rows.map(({ covered, row, status }) =>
                        Effect.gen(function* trim() {
                            if (status === "unpaid") {
                                yield* deleteInstallment(db, row.id, now);
                                return;
                            }
                            if (status !== "partial") {
                                return;
                            }
                            if (covered > row.fee) {
                                const amount = roundToMinorUnits(covered - row.fee, entry.plan.currency);
                                yield* updateInstallmentInTransaction(db, row.id, { amount }, now);
                                return;
                            }
                            yield* query("delete-plan", () =>
                                db
                                    .update(transactions)
                                    .set({ installmentId: null, updatedAt: now })
                                    .where(and(eq(transactions.installmentId, row.id), isNull(transactions.deletedAt)))
                            );
                            yield* updateInstallmentInTransaction(db, row.id, { amount: covered }, now);
                        })
                    ),
                    { concurrency: "unbounded", discard: true }
                );
                return false;
            }),
            (cause) => new InstallmentsError({ cause, operation: "delete-plan" })
        );
    }),

    removeFee: Effect.fn("Installments.removeFee")(function* removeFee(
        db: Database,
        installmentId: string,
        now: Date = new Date()
    ) {
        const fees = yield* read("remove-fee", () => liveFees(db, installmentId));
        yield* tombstoneFees(
            "remove-fee",
            db,
            fees.map((fee) => fee.id),
            now
        );
    }),

    recordPayment: Effect.fn("Installments.recordPayment")(function* recordPayment(
        db: Database,
        input: InstallmentPaymentInput
    ) {
        const plan = yield* livePlan("record-payment", db, input.planId);
        const account = yield* liabilityAccount("record-payment", db, plan.accountId);
        const { source } = input;
        if (source === null) {
            if (!(input.amount > 0)) {
                return yield* new InstallmentsError({ operation: "record-payment", reason: "payment-not-positive" });
            }
            const [row] = yield* outsideRows(db, plan.id, account.currency, [input], yield* DateTime.nowAsDate);
            if (!row) {
                return yield* new InstallmentsError({ operation: "record-payment", reason: "no-outside-row" });
            }
            yield* query("record-payment", () => db.insert(outsidePayments).values(row));
            return row.id;
        }
        const { id, write } = yield* stageTransfer(
            db,
            paymentTransfer(plan.id, account.id, account.currency, { ...input, source })
        );
        yield* transaction(db, write, (cause) => new InstallmentsError({ cause, operation: "record-payment" }));
        return id;
    }),

    // Applies a transfer that already reached the liability, so it writes no money: the transfer's own legs moved it.
    applyAllocations: Effect.fn("Installments.applyAllocations")(function* applyAllocations(
        db: Database,
        rows: readonly InstallmentAllocationInput[]
    ) {
        if (rows.length === 0) {
            return [];
        }
        if (rows.some((row) => !(row.amount > 0))) {
            return yield* new InstallmentsError({
                operation: "apply-allocations",
                reason: "allocation-not-positive",
            });
        }
        const now = yield* DateTime.nowAsDate;
        const transferIds = [...new Set(rows.map((row) => row.transferId))];
        return yield* transaction(
            db,
            Effect.gen(function* write() {
                const plans = yield* read("apply-allocations", () => livePlansQuery(db).all());
                const live = yield* read("apply-allocations", () => allocationTransfersQuery(db, transferIds).all());
                const allocations = yield* read("apply-allocations", () => liveInstallmentAllocationsQuery(db).all());
                const { freeByTransfer } = effectiveAllocations(plans, live, allocations);
                const planById = new Map(plans.map((plan) => [plan.id, plan]));
                const transferById = new Map(live.map((transfer) => [transfer.id, transfer]));
                const free = new Map(
                    live.map((transfer) => [
                        transfer.id,
                        toMinorUnits(freeByTransfer.get(transfer.id) ?? 0, transfer.toCurrency),
                    ])
                );
                const accepted: InstallmentAllocationInput[] = [];
                for (const row of rows) {
                    const plan = planById.get(row.planId);
                    const transfer = transferById.get(row.transferId);
                    if (
                        !plan ||
                        !transfer ||
                        transfer.toAccountId !== plan.accountId ||
                        transfer.toCurrency !== plan.currency
                    ) {
                        return yield* new InstallmentsError({
                            operation: "apply-allocations",
                            reason: "allocation-transfer-invalid",
                        });
                    }
                    const minor = toMinorUnits(row.amount, transfer.toCurrency);
                    const available = free.get(row.transferId) ?? 0;
                    if (minor > available) {
                        return yield* new InstallmentsError({
                            operation: "apply-allocations",
                            reason: "allocation-too-large",
                        });
                    }
                    free.set(row.transferId, available - minor);
                    accepted.push({ ...row, amount: minor / 10 ** decimalsFor(transfer.toCurrency) });
                }
                const rowsToInsert = accepted.map((row) => ({
                    amount: row.amount,
                    dateCreated: now,
                    id: newId(),
                    planId: row.planId,
                    transferId: row.transferId,
                    updatedAt: now,
                }));
                yield* query("apply-allocations", () => db.insert(installmentAllocations).values(rowsToInsert));
                return rowsToInsert.map((row) => row.id);
            }),
            (cause) => new InstallmentsError({ cause, operation: "apply-allocations" })
        );
    }),

    updateInstallment: (db: Database, id: string, patch: InstallmentPatch, now?: Date) =>
        transaction(
            db,
            updateInstallmentInTransaction(db, id, patch, now),
            (cause) => new InstallmentsError({ cause, operation: "update-installment" })
        ),

    /**
     * Rewrites an entry, and with it the plan it was bought on. `plan` lays the pending installments out again; without
     * it a new price alone does, over the same installments and dates. Returns whether the schedule changed.
     */
    updatePurchase: Effect.fn("Installments.updatePurchase")(function* updatePurchase<E = never>(
        db: Database,
        transactionId: string,
        input: TransactionInput,
        { inSameTransaction, plan }: Pick<CreateOptions<E>, "inSameTransaction"> & { plan?: PlanLayout } = {}
    ) {
        return yield* transaction(
            db,
            Effect.gen(function* write() {
                const zone = yield* ledgerZoneOf(db);
                const now = yield* DateTime.nowAsDate;
                const previous = yield* read("update-purchase", () => getTransactionById(db, transactionId));
                const entry = yield* read("update-purchase", () =>
                    planIdForPurchase(db, transactionId) === null
                        ? undefined
                        : readPlans(db, now, undefined, zone).find((each) => each.plan.transactionId === transactionId)
                );
                if (plan !== undefined && entry === undefined) {
                    return yield* new InstallmentsError({ operation: "update-purchase", reason: "plan-missing" });
                }
                yield* transactionsRepo.update(db, transactionId, input, { inSameTransaction });
                const current = yield* read("update-purchase", () => getTransactionById(db, transactionId));
                if (entry === undefined || previous === null || current === null || entry.standing.rows.length === 0) {
                    return false;
                }
                const repriced = current.amount !== previous.amount || current.currency !== previous.currency;
                if (plan === undefined && !repriced) {
                    return false;
                }
                const price = yield* followedTotal(db, entry, previous, current);
                const edited = editedPlan(
                    entry.plan.id,
                    entry.standing.rows,
                    { ...(plan ?? planLayout(entry.standing.rows, zone)), price },
                    entry.plan.currency,
                    zone
                );
                if ("problem" in edited) {
                    return yield* new InstallmentsError({
                        operation: "update-purchase",
                        reason: REFUSED[edited.problem.kind],
                    });
                }
                yield* writeEditedPlan(db, entry.plan.id, edited);
                return true;
            }),
            (cause) => new InstallmentsError({ cause, operation: "update-purchase" })
        );
    }),
};

export function planIdForPurchase(db: Database, transactionId: string): string | null {
    const [plan] = db
        .select({ id: installmentPlans.id })
        .from(installmentPlans)
        .where(and(eq(installmentPlans.transactionId, transactionId), isNull(installmentPlans.deletedAt)))
        .limit(1)
        .all();
    return plan?.id ?? null;
}

export function livePlansQuery(db: Database, accountId?: string, pending: PendingDeletes = NO_PENDING_DELETES) {
    return db
        .select({
            accountId: installmentPlans.accountId,
            currency: accounts.currency,
            dateCreated: installmentPlans.dateCreated,
            id: installmentPlans.id,
            transactionId: installmentPlans.transactionId,
        })
        .from(installmentPlans)
        .innerJoin(accounts, eq(accounts.id, installmentPlans.accountId))
        .where(
            and(
                isNull(installmentPlans.deletedAt),
                accountId === undefined ? undefined : eq(installmentPlans.accountId, accountId),
                kept("installmentPlans", pending)
            )
        )
        .orderBy(asc(installmentPlans.dateCreated));
}

export function liveInstallmentsQuery(db: Database) {
    return db
        .select({
            amount: installments.amount,
            dueDate: installments.dueDate,
            id: installments.id,
            planId: installments.planId,
            sequence: installments.sequence,
        })
        .from(installments)
        .where(isNull(installments.deletedAt));
}

// Only transfers still arriving on the order's account count, so one re-pointed in the editor stops paying it.
export function planPaymentsQuery(db: Database, pending: PendingDeletes = NO_PENDING_DELETES, settledBy?: Date) {
    return db
        .select({ paid: sql<number>`sum(${transfers.toAmount})`, planId: installmentPlans.id })
        .from(transfers)
        .innerJoin(
            installmentPlans,
            and(
                eq(installmentPlans.id, transfers.installmentPlanId),
                eq(installmentPlans.accountId, transfers.toAccountId)
            )
        )
        .where(
            and(
                isNull(transfers.deletedAt),
                isNotNull(transfers.installmentPlanId),
                settledBy === undefined ? undefined : lte(transfers.date, settledBy),
                kept("transfers", pending)
            )
        )
        .groupBy(installmentPlans.id);
}

export function planFeesQuery(db: Database) {
    return db
        .select({ fee: sql<number>`sum(${transactions.amount})`, installmentId: installments.id })
        .from(transactions)
        .innerJoin(installments, eq(installments.id, transactions.installmentId))
        .innerJoin(installmentPlans, eq(installmentPlans.id, installments.planId))
        .innerJoin(accounts, eq(accounts.id, installmentPlans.accountId))
        .where(
            and(
                isNotNull(transactions.installmentId),
                isNull(transactions.deletedAt),
                eq(transactions.income, false),
                eq(transactions.accountId, installmentPlans.accountId),
                eq(transactions.currency, accounts.currency)
            )
        )
        .groupBy(installments.id);
}

export function lastFeeAmount(db: Database, accountId: string): number | null {
    const [fee] = db
        .select({ amount: transactions.amount })
        .from(transactions)
        .where(
            and(
                eq(transactions.accountId, accountId),
                isNotNull(transactions.installmentId),
                isNull(transactions.deletedAt)
            )
        )
        .orderBy(desc(transactions.date))
        .limit(1)
        .all();
    return fee?.amount ?? null;
}

export function liveOutsidePaymentsQuery(db: Database) {
    return db
        .select({
            amount: outsidePayments.amount,
            date: outsidePayments.date,
            id: outsidePayments.id,
            planId: outsidePayments.planId,
        })
        .from(outsidePayments)
        .where(isNull(outsidePayments.deletedAt))
        .orderBy(asc(outsidePayments.date));
}

export function liveInstallmentAllocationsQuery(db: Database) {
    return db
        .select({
            amount: installmentAllocations.amount,
            dateCreated: installmentAllocations.dateCreated,
            deletedAt: installmentAllocations.deletedAt,
            id: installmentAllocations.id,
            planId: installmentAllocations.planId,
            transferId: installmentAllocations.transferId,
        })
        .from(installmentAllocations)
        .where(isNull(installmentAllocations.deletedAt))
        .orderBy(asc(installmentAllocations.dateCreated), asc(installmentAllocations.id));
}

const transferColumns = {
    date: transfers.date,
    deletedAt: transfers.deletedAt,
    fromAccountId: transfers.fromAccountId,
    id: transfers.id,
    installmentPlanId: transfers.installmentPlanId,
    toAccountId: transfers.toAccountId,
    toAmount: transfers.toAmount,
    toCurrency: transfers.toCurrency,
};

/** Only what an allocation can count: a live transfer that names no plan. */
export function allocationTransfersQuery(db: Database, transferIds?: readonly string[], settledBy?: Date) {
    return db
        .select(transferColumns)
        .from(transfers)
        .where(
            and(
                isNull(transfers.deletedAt),
                isNull(transfers.installmentPlanId),
                transferIds === undefined ? undefined : inArray(transfers.id, [...transferIds]),
                settledBy === undefined ? undefined : lte(transfers.date, settledBy)
            )
        );
}

export function freePaymentTransfersQuery(db: Database, accountId: string) {
    return db
        .select(transferColumns)
        .from(transfers)
        .innerJoin(accounts, and(eq(accounts.id, transfers.toAccountId), eq(accounts.currency, transfers.toCurrency)))
        .where(
            and(isNull(transfers.deletedAt), isNull(transfers.installmentPlanId), eq(transfers.toAccountId, accountId))
        )
        .orderBy(asc(transfers.date), asc(transfers.id));
}

export function planPurchasesQuery(db: Database) {
    return db
        .select({
            amount: transactions.amount,
            categoryId: transactions.categoryId,
            currency: transactions.currency,
            date: transactions.date,
            id: transactions.id,
            note: transactions.note,
        })
        .from(transactions)
        .innerJoin(installmentPlans, eq(installmentPlans.transactionId, transactions.id))
        .where(isNull(installmentPlans.deletedAt));
}

type RowOf<Query extends (db: Database) => { all: () => unknown[] }> = ReturnType<ReturnType<Query>["all"]>[number];
export type PlanRow = RowOf<typeof livePlansQuery>;
type StoredInstallmentRow = RowOf<typeof liveInstallmentsQuery>;
export type InstallmentRow = StoredInstallmentRow & { fee: number };
type FeeRow = RowOf<typeof planFeesQuery>;
type PaymentRow = RowOf<typeof planPaymentsQuery>;
export type OutsidePaymentRow = RowOf<typeof liveOutsidePaymentsQuery>;
export type PurchaseRow = RowOf<typeof planPurchasesQuery>;
type AllocationRow = RowOf<typeof liveInstallmentAllocationsQuery>;
type AllocationTransferRow = RowOf<typeof allocationTransfersQuery>;

export interface PlanWithStanding {
    outsidePayments: OutsidePaymentRow[];
    plan: PlanRow;
    /** Null only while the purchase entry is missing on this device, e.g. mid-sync. */
    purchase: PurchaseRow | null;
    standing: PlanStanding<InstallmentRow>;
}

export interface UpcomingInstallment {
    accountId: string;
    currency: string;
    planId: string;
    purchase: PurchaseRow | null;
    standing: InstallmentStanding<InstallmentRow>;
}

export function assemblePlans(
    reads: {
        allocationTransfers: readonly AllocationTransferRow[];
        allocations: readonly AllocationRow[];
        fees: readonly FeeRow[];
        installments: readonly StoredInstallmentRow[];
        outside: readonly OutsidePaymentRow[];
        payments: readonly PaymentRow[];
        plans: readonly PlanRow[];
        purchases: readonly PurchaseRow[];
    },
    today: Date,
    zone = DEVICE_ZONE
): PlanWithStanding[] {
    const feeByRow = new Map(reads.fees.map((row) => [row.installmentId, row.fee]));
    const rowsByPlan = new Map<string, InstallmentRow[]>();
    for (const row of reads.installments) {
        rowsByPlan.set(row.planId, [...(rowsByPlan.get(row.planId) ?? []), { ...row, fee: feeByRow.get(row.id) ?? 0 }]);
    }
    const outsideByPlan = new Map<string, OutsidePaymentRow[]>();
    for (const row of reads.outside) {
        outsideByPlan.set(row.planId, [...(outsideByPlan.get(row.planId) ?? []), row]);
    }
    const paidByPlan = new Map(reads.payments.map((row) => [row.planId, row.paid]));
    const allocated = effectiveAllocations(reads.plans, reads.allocationTransfers, reads.allocations).paidByPlan;
    const purchases = new Map(reads.purchases.map((row) => [row.id, row]));
    return reads.plans.map((plan) => {
        const outside = outsideByPlan.get(plan.id) ?? [];
        const paid =
            outside.reduce((total, row) => total + row.amount, paidByPlan.get(plan.id) ?? 0) +
            (allocated.get(plan.id) ?? 0);
        return {
            outsidePayments: outside,
            plan,
            purchase: purchases.get(plan.transactionId) ?? null,
            standing: planStanding(rowsByPlan.get(plan.id) ?? [], paid, today, plan.currency, zone),
        };
    });
}

// Overdue rows are included: a due-soon list that hid a missed payment would be the wrong kind of calm.
export function upcomingInstallments(
    plans: readonly PlanWithStanding[],
    through: Date,
    zone = DEVICE_ZONE
): UpcomingInstallment[] {
    const calendar = zonedCalendar(zone);
    const throughMs =
        zone.timeZone === null
            ? calendar.startOfDay(through).getTime()
            : calendar.nextDayStart(through.getTime()).getTime() - 1;
    return plans
        .flatMap(({ plan, purchase, standing }) =>
            standing.rows
                .filter((row) => row.status !== "paid" && row.row.dueDate.getTime() <= throughMs)
                .map((row) => ({
                    accountId: plan.accountId,
                    currency: plan.currency,
                    planId: plan.id,
                    purchase,
                    standing: row,
                }))
        )
        .sort((a, b) => a.standing.row.dueDate.getTime() - b.standing.row.dueDate.getTime());
}

export function readPlans(db: Database, today: Date, accountId?: string, zone = DEVICE_ZONE): PlanWithStanding[] {
    return assemblePlans(
        {
            allocationTransfers: allocationTransfersQuery(db).all(),
            allocations: liveInstallmentAllocationsQuery(db).all(),
            fees: planFeesQuery(db).all(),
            installments: liveInstallmentsQuery(db).all(),
            outside: liveOutsidePaymentsQuery(db).all(),
            payments: planPaymentsQuery(db).all(),
            plans: livePlansQuery(db, accountId).all(),
            purchases: planPurchasesQuery(db).all(),
        },
        today,
        zone
    );
}
