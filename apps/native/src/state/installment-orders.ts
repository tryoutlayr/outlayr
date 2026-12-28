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
import { enterParts } from "@/data/ori-changes-core";
import type { OriChange } from "@/data/ori-changes-core";
import { getTransactionById } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { scannedOrder } from "@/domain/installment-scan";
import type { InstallmentSeed } from "@/domain/installment-scan";
import { foldName } from "@/domain/voice-entry";
import type { InstallmentPlanDraft } from "@/lib/cloud-ai";
import { appRuntime } from "@/lib/runtime";
import { rearmInstallmentReminders } from "@/state/surfaces-commands";

import { createRuntimeCommand } from "./atom-command";
import { queueLookup, writeTagPicks } from "./entry-commit";
import type { TagPicks } from "./entry-commit";
import { logged } from "./entry-save";
import { sendOutcomesSoon } from "./ori-outcomes";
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
    fees: readonly SeededFee[];
    /** Which of the plans in the scan it is. */
    index: number;
    name: string;
    plan: InstallmentPlanDraft;
}

/**
 * What tells the plans of a photo apart, whatever order another reading of it lists them in: the shop, and what is due
 * when. Those alike in that are ranked by the rest, which two readings may not agree on. Only equal ones are counted.
 */
function planTargets(plans: readonly InstallmentPlanDraft[]): string[] {
    const read = plans.map(({ accountName, currency, name, provider, rows }) => {
        const due = rows.map(({ amount, dueDate }) => `${dueDate} ${amount}`).sort();
        const settled = rows.map(({ dueDate, fee, paid }) => `${dueDate} ${paid} ${fee}`).sort();
        return {
            rest: JSON.stringify([accountName, currency, provider, settled]),
            said: [foldName(name ?? provider ?? ""), ...due].join(" "),
        };
    });
    return read.map(({ rest, said }, index) => {
        const alike = read.filter((other) => other.said === said);
        const equal = read.slice(0, index).filter((other) => other.said === said && other.rest === rest);
        return `${said} ${alike.filter((other) => other.rest < rest).length + equal.length}`;
    });
}

/** Null when the write, which reads the zone again, finds the schedule of a standing scan empty. */
const placeScanned = (
    db: Database,
    { account, fees, name, plan }: ScannedImport,
    callbacks: { onFeesFailed: () => void; onOrdered: () => void }
) =>
    placeOrder(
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
        callbacks,
        "scan"
    ).pipe(
        // Skipping an empty schedule lets the orders after it still save.
        Effect.catchIf(
            (error) => error instanceof InstallmentsError && error.reason === "empty-schedule",
            () => Effect.succeed(null)
        )
    );

const lookUpMerchant = (db: Database, id: string) => logged("Failed to queue the merchant lookup")(queueLookup(db, id));

export const importScannedOrders = Effect.fn("InstallmentOrder.importScannedOrders")(function* importScannedOrders({
    db,
    imports,
    onFeesFailed,
    onSaved,
    ori,
}: {
    db: Database;
    imports: readonly ScannedImport[];
    onFeesFailed: () => void;
    onSaved: (position: number) => void;
    /** The change the scan was opened to finish. `plans` are all the ones it read, left out or not. */
    ori?: { change: OriChange; plans: readonly InstallmentPlanDraft[] };
}) {
    if (ori !== undefined) {
        // One change has one outcome, so its orders go in together and none is shown as saved before all are.
        const targets = planTargets(ori.plans);
        const { ids } = yield* enterParts(
            db,
            ori.change,
            targets,
            imports.map((item) => ({
                target: targets[item.index] ?? "",
                write: placeScanned(db, item, { onFeesFailed, onOrdered: () => undefined }),
            }))
        );
        yield* sendOutcomesSoon(db);
        for (const id of ids) {
            yield* lookUpMerchant(db, id);
        }
        return;
    }
    for (const [position, item] of imports.entries()) {
        const transactionId = yield* placeScanned(db, item, { onFeesFailed, onOrdered: () => onSaved(position) });
        if (transactionId !== null) {
            yield* lookUpMerchant(db, transactionId);
        }
    }
});

export const importScannedOrdersCommand = createRuntimeCommand(appRuntime, {
    execute: importScannedOrders,
    label: "installment-flow:import-scanned-orders",
});
