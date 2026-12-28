import { ERASED_DATE, ERASED_TRANSACTION, ERASED_TRANSFER } from "@outlayr/money/erase";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, isNotNull, isNull, ne, notInArray } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Meta } from "@/data/app-meta-core";
import { TOMBSTONED_BUDGET, TOMBSTONED_MAIN_BUDGET } from "@/data/budgets-core";
import { noteErasedPhotos } from "@/data/erased-traces";
import { ledgerZoneOf } from "@/data/ledger-zone";
import type { Database } from "@/db/client";
import {
    accounts,
    budgetPlans,
    budgets,
    installmentAllocations,
    installmentPlans,
    installments,
    mainBudget,
    outsideMoves,
    outsidePayments,
    transactionAttachments,
    transactionPhotos,
    transactionSplits,
    transactions,
    transfers,
} from "@/db/schema";
import { transaction } from "@/db/transaction";

const EraseScope = Schema.Literals(["transactions", "everything"]);
export type EraseScope = typeof EraseScope.Type;

export { ERASED_DATE, ERASED_TRANSACTION, ERASED_TRANSFER } from "@outlayr/money/erase";

export class EraseLedgerError extends Schema.TaggedError<EraseLedgerError>()("EraseLedgerError", {
    cause: Schema.Defect(),
    scope: EraseScope,
}) {
    override get message(): string {
        return `Erasing ${this.scope} failed`;
    }
}

const query = <A>(scope: EraseScope, run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new EraseLedgerError({ cause, scope }), try: run });

// The zero instant keeps a scrubbed row out of Recently Deleted. Its calendar must still match a pulled copy.
export const erasedRows = Effect.fn("Erase.erasedRows")(function* erasedRows(db: Database, now: Date) {
    const zone = yield* ledgerZoneOf(db);
    const { day, month } = zone.timeZone === null ? ERASED_TRANSACTION : zonedCalendar(zone).calendar(ERASED_DATE);
    const stamp = { day, deletedAt: now, month, updatedAt: now };
    return {
        transaction: { ...ERASED_TRANSACTION, ...stamp },
        transfer: { ...ERASED_TRANSFER, ...stamp },
    };
});

// Tombstoned, not dropped: a hard delete leaves nothing to replicate, so the first pull would hand the ledger back.
// Already-tombstoned rows are skipped so a second erase doesn't re-stamp and push unchanged rows.
export const eraseLedger = Effect.fn("Erase.eraseLedger")(function* eraseLedger(db: Database, scope: EraseScope) {
    const now = yield* DateTime.nowAsDate;

    yield* transaction(
        db,
        Effect.gen(function* write() {
            const erased = yield* erasedRows(db, now);
            // An entry in Recently Deleted can still come back, so it keeps how it was split.
            const restorable = db
                .select({ id: transactions.id })
                .from(transactions)
                .where(and(isNotNull(transactions.deletedAt), ne(transactions.date, ERASED_DATE)));
            // One in Recently Deleted keeps its photo too, and a file a row still names is not removed.
            for (const table of [transactions, transactionAttachments, transactionPhotos]) {
                const held = yield* query(scope, () =>
                    db.select({ imageUri: table.imageUri }).from(table).where(isNull(table.deletedAt))
                );
                yield* noteErasedPhotos(
                    db,
                    held.map(({ imageUri }) => imageUri)
                );
            }
            yield* query(scope, () =>
                db.update(transactions).set(erased.transaction).where(isNull(transactions.deletedAt))
            );
            yield* query(scope, () => db.update(transfers).set(erased.transfer).where(isNull(transfers.deletedAt)));
            yield* query(scope, () =>
                db
                    .update(installments)
                    .set({ amount: 0, deletedAt: now, dueDate: ERASED_DATE, updatedAt: now })
                    .where(isNull(installments.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(outsidePayments)
                    .set({ amount: 0, amountUsd: null, date: ERASED_DATE, deletedAt: now, updatedAt: now })
                    .where(isNull(outsidePayments.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(outsideMoves)
                    .set({ amount: 0, amountUsd: null, date: ERASED_DATE, deletedAt: now, note: "", updatedAt: now })
                    .where(isNull(outsideMoves.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(transactionAttachments)
                    .set({ deletedAt: now, imageKey: null, imageUri: null, name: null, updatedAt: now })
                    .where(isNull(transactionAttachments.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(transactionPhotos)
                    .set({ deletedAt: now, imageColor: null, imageKey: null, imageUri: null, updatedAt: now })
                    .where(isNull(transactionPhotos.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(transactionSplits)
                    .set({ amount: 0, categoryId: null, deletedAt: now, updatedAt: now })
                    .where(
                        and(
                            isNull(transactionSplits.deletedAt),
                            notInArray(transactionSplits.transactionId, restorable)
                        )
                    )
            );
            yield* query(scope, () =>
                db
                    .update(installmentAllocations)
                    .set({ amount: 0, dateCreated: ERASED_DATE, deletedAt: now, updatedAt: now })
                    .where(isNull(installmentAllocations.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(installmentPlans)
                    .set({ dateCreated: ERASED_DATE, deletedAt: now, updatedAt: now })
                    .where(isNull(installmentPlans.deletedAt))
            );
            yield* query(scope, () =>
                db.update(accounts).set({ checkedAt: null, updatedAt: now }).where(isNotNull(accounts.checkedAt))
            );
            yield* Meta.remove(db, ["autologWaiting", "notificationDebts"]);

            if (scope !== "everything") {
                return;
            }
            yield* query(scope, () =>
                db
                    .update(budgets)
                    .set({ ...TOMBSTONED_BUDGET, deletedAt: now, updatedAt: now })
                    .where(isNull(budgets.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(mainBudget)
                    .set({ ...TOMBSTONED_MAIN_BUDGET, deletedAt: now, updatedAt: now })
                    .where(isNull(mainBudget.deletedAt))
            );
            yield* query(scope, () =>
                db
                    .update(budgetPlans)
                    .set({ amount: null, currency: null, deletedAt: now, updatedAt: now })
                    .where(isNull(budgetPlans.deletedAt))
            );
        }),
        (cause) => new EraseLedgerError({ cause, scope })
    );
});
