import type { InstallmentPlanSaved } from "@outlayr/money/entry-analytics";
import type { PlanLayout } from "@outlayr/money/installment-edit";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { Account } from "@/data/accounts-core";
import { captureInstallmentPlanSaved } from "@/data/entry-filed-core";
import { InstallmentsError, installmentsRepo, liveInstallmentsQuery } from "@/data/installments-core";
import type { InstallmentOrderSource } from "@/data/installments-core";
import { getTransactionById } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { scannedOrder } from "@/domain/installment-scan";
import type { InstallmentSeed } from "@/domain/installment-scan";
import type { InstallmentPlanDraft } from "@/lib/cloud-ai";
import { appRuntime } from "@/lib/runtime";
import { rearmInstallmentReminders } from "@/state/surfaces-commands";

import { createRuntimeCommand } from "./atom-command";
import { queueLookup, writeTagPicks } from "./entry-commit";
import type { TagPicks } from "./entry-commit";
import { logged } from "./entry-save";
import { editedInput } from "./ori-plan";

type SeededFee = InstallmentSeed["fees"][number];

const addSeededFees = Effect.fn("InstallmentOrder.addSeededFees")(function* addSeededFees(
    db: Database,
    fees: readonly SeededFee[],
    orderPlanId: string,
    paidOutside: number,
    onFailed: () => void
) {
    const cuotas = liveInstallmentsQuery(db)
        .all()
        .filter((row) => row.planId === orderPlanId);
    yield* Effect.all(
        fees.map((fee) =>
            Effect.gen(function* addFee() {
                const cuota = cuotas.find((row) => row.sequence === fee.sequence);
                if (cuota === undefined) {
                    return;
                }
                const nowMs = yield* Clock.currentTimeMillis;
                const charged = DateTime.toDate(DateTime.makeUnsafe(Math.min(cuota.dueDate.getTime(), nowMs)));
                yield* installmentsRepo.addFee(db, { amount: fee.amount, date: charged, installmentId: cuota.id });
                if (fee.sequence <= paidOutside) {
                    yield* installmentsRepo.recordPayment(db, {
                        amount: fee.amount,
                        date: charged,
                        planId: orderPlanId,
                        source: null,
                    });
                }
            }).pipe(Effect.uninterruptible)
        ),
        { concurrency: "unbounded" }
    ).pipe(
        Effect.catchCause((cause) =>
            Effect.andThen(
                Effect.logError("Failed to save a scanned late fee", Cause.squash(cause)),
                Effect.sync(onFailed)
            )
        )
    );
});

export const placeOrder = Effect.fn("InstallmentOrder.placeOrder")(function* placeOrder<E = never>(
    db: Database,
    order: InstallmentOrderSource<E>,
    fees: readonly SeededFee[],
    callbacks: { onFeesFailed: () => void; onOrdered: () => void },
    source: InstallmentPlanSaved["source"]
) {
    const { paidOutside, planId, transactionId } = yield* installmentsRepo.createOrder(db, order);
    callbacks.onOrdered();
    captureInstallmentPlanSaved({ mode: "create", source });
    yield* addSeededFees(db, fees, planId, paidOutside, callbacks.onFeesFailed);
    rearmInstallmentReminders(db);
    return transactionId;
});

interface OrderEdit {
    amount: number;
    categoryId: string | null;
    name: string;
    /** Undefined when only the purchase changed, which leaves every installment as it is. */
    plan: PlanLayout | undefined;
    tags: TagPicks;
}

export const editOrder = Effect.fn("InstallmentOrder.editOrder")(function* editOrder(
    db: Database,
    transactionId: string,
    { amount, categoryId, name, plan, tags }: OrderEdit
) {
    const purchase = getTransactionById(db, transactionId);
    if (purchase === null || purchase.deletedAt !== null) {
        return yield* new InstallmentsError({ operation: "update-purchase", reason: "plan-missing" });
    }
    yield* installmentsRepo.updatePurchase(
        db,
        transactionId,
        editedInput(db, purchase, {
            // An amount that did not move must not read as one that did, or the frozen rate is asked for again.
            amount: amount === purchase.amount ? undefined : amount,
            categoryId: categoryId ?? undefined,
            merchant: name,
        }),
        { inSameTransaction: (id) => writeTagPicks(db, id, tags), plan }
    );
    captureInstallmentPlanSaved({ mode: "edit", source: "form" });
    rearmInstallmentReminders(db);
    return transactionId;
});

interface ScannedImport {
    account: Account;
    name: string;
    fees: readonly SeededFee[];
    plan: InstallmentPlanDraft;
}

const importScannedOrders = Effect.fn("InstallmentOrder.importScannedOrders")(function* importScannedOrders({
    db,
    imports,
    onFeesFailed,
    onSaved,
}: {
    db: Database;
    imports: readonly ScannedImport[];
    onFeesFailed: () => void;
    onSaved: (position: number) => void;
}) {
    for (const [position, { account, name, plan, fees }] of imports.entries()) {
        const transactionId = yield* placeOrder(
            db,
            (zone) => {
                const order = scannedOrder(plan, account.currency, zone);
                return (
                    order && {
                        draft: order.draft,
                        price: order.price,
                        purchase: {
                            accountId: account.id,
                            amount: order.price,
                            categoryId: null,
                            currency: account.currency,
                            date: order.purchaseDay,
                            details: null,
                            income: false,
                            note: name,
                            unreviewed: true,
                        },
                        upfront: null,
                    }
                );
            },
            fees,
            { onFeesFailed, onOrdered: () => onSaved(position) },
            "scan"
        ).pipe(
            // The write re-reads the zone, so a scan the screen judged standing can come out empty.
            // Skipping an empty schedule lets the orders after it still save.
            Effect.catchIf(
                (error) => error instanceof InstallmentsError && error.reason === "empty-schedule",
                () => Effect.succeed(null)
            )
        );
        if (transactionId === null) {
            continue;
        }
        yield* logged("Failed to queue the merchant lookup")(queueLookup(db, transactionId));
    }
});

export const importScannedOrdersCommand = createRuntimeCommand(appRuntime, {
    execute: importScannedOrders,
    label: "installment-flow:import-scanned-orders",
});
