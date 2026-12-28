import { savedFeeInput } from "@outlayr/money/card-fee";
import { ENTRY_RATE_TYPES } from "@outlayr/money/rates";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { getAccountById } from "@/data/accounts-core";
import { cardFeeFor } from "@/data/card-fees-core";
import { NO_PENDING_DELETES } from "@/data/deletion-plan";
import { captureEntrySaved, captureInstallmentPlanSaved } from "@/data/entry-filed-core";
import { expenseSharesOf, writeShares } from "@/data/expense-shares-core";
import { installmentsRepo } from "@/data/installments-core";
import { readOriPlanLedger } from "@/data/ori-plan-ledger";
import { backfillRecurring } from "@/data/recurrence-backfill";
import { getTransactionById, transactionsRepo } from "@/data/transactions-core";
import type { Transaction, TransactionInput } from "@/data/transactions-core";
import { savedTransfer, transfersRepo } from "@/data/transfers-core";
import type { Database } from "@/db/client";
import { RowIds } from "@/domain/ids";
import { brandOf } from "@/domain/ori-brand";
import { isEntryWrite, isSettingWrite, isSetupWrite, stillReads } from "@/domain/ori-plan";
import type { EntryWrite, OriPatch, PlanWrite } from "@/domain/ori-plan";
import type { SettingWrite } from "@/domain/ori-setup";
import { savableEntry, savableTransfer } from "@/domain/voice-entry";
import { findCompanyBrand } from "@/lib/company-brand";
import { freshEntries } from "@/lib/fresh-entries";
import { syncSubscriptionReminders } from "@/lib/subscription-reminder-sync";
import { trackUsage } from "@/lib/usage-events";
import { voiceEntryDraft } from "@/screens/transaction/entry-drafts";

import { dressAccount, pickKeptLogo, pickLogoInTime } from "./brand-logo";
import type { BrandLogo } from "./brand-logo";
import { discardStoredPhoto } from "./entry-commands";
import { noteSavedEntry, writeEntry } from "./entry-commit";
import type { EntryCommit } from "./entry-commit";
import { logged } from "./entry-save";
import { recordLedgerChange, undoLedgerChange } from "./ledger-change";
import type { RowChange } from "./ledger-change";
import { carryOutMoney } from "./ori-money";
import { alongUndo, sendOutcomesSoon } from "./ori-outcomes";
import type { OriChat, OriOutcome } from "./ori-outcomes";
import { readPlanSource } from "./ori-plan-source";
import type { OriPlanSource } from "./ori-plan-source";
import { carryOutSetup, undoSettings } from "./ori-setup";
import { rearmInstallmentReminders } from "./surfaces-commands";

/** The ledger moved on after the plan was read, so it has to be read again before anything is written. */
export class OriPlanStale extends Schema.TaggedError<OriPlanStale>()("OriPlanStale", {}) {}

function rateFor(row: Transaction, patch: OriPatch): Pick<TransactionInput, "exchangeRate" | "exchangeRateType"> {
    const type = ENTRY_RATE_TYPES.find((candidate) => candidate === row.exchangeRateType);
    const moved = patch.amount !== undefined || patch.date !== undefined;
    // Absent keeps the frozen value, or quotes the new currency afresh.
    if (type === undefined || patch.currency !== undefined || !moved) {
        return {};
    }
    return patch.date === undefined || type === "custom"
        ? { exchangeRate: row.exchangeRate, exchangeRateType: type }
        : { exchangeRateType: type };
}

/** The row as it stands with only the patch on top: whatever a sentence cannot say has to survive it. */
export function editedInput(db: Database, row: Transaction, patch: OriPatch): TransactionInput {
    const fee = cardFeeFor(db, row.id);
    const input: TransactionInput = {
        accountId: patch.accountId ?? row.accountId,
        amount: patch.amount ?? row.amount,
        categoryId: patch.categoryId ?? row.categoryId,
        currency: patch.currency ?? row.currency,
        customColor: row.customColor,
        date: patch.date ?? row.date,
        details: patch.details ?? row.details,
        emoji: row.emoji,
        icon: row.icon,
        imageColor: row.imageColor,
        imageUri: row.imageUri,
        income: row.income,
        note: patch.merchant ?? row.note,
        onceRecurring: row.onceRecurring,
        recurringAnchorDay: patch.date === undefined ? row.recurringAnchorDay : null,
        recurringCoefficient: row.recurringCoefficient,
        recurringEndDate: row.recurringEndDate,
        recurringType: row.recurringType,
        ...rateFor(row, patch),
    };
    if (fee !== null && fee.currency !== null) {
        input.fee = savedFeeInput({ ...fee, currency: fee.currency });
    }
    return input;
}

export const editEntry = Effect.fn("OriPlan.editEntry")(function* editEntry(
    db: Database,
    id: string,
    patch: OriPatch,
    anchorDay?: number
) {
    const row = getTransactionById(db, id);
    if (row === null || row.deletedAt !== null) {
        return yield* new OriPlanStale();
    }
    const shares = expenseSharesOf(db, id);
    const planMoved = yield* installmentsRepo.updatePurchase(
        db,
        id,
        { ...editedInput(db, row, patch), ...(anchorDay !== undefined && { recurringAnchorDay: anchorDay }) },
        // The loans carry the entry's own date, account and name.
        shares.length === 0 ? {} : { inSameTransaction: () => writeShares(db, id, shares) }
    );
    return { income: row.income, planMoved };
});

const editTransfer = Effect.fn("OriPlan.editTransfer")(function* editTransfer(
    db: Database,
    id: string,
    patch: OriPatch
) {
    const saved = savedTransfer(db, id);
    if (saved === null) {
        return yield* new OriPlanStale();
    }
    const amount = patch.amount ?? saved.sent;
    return yield* transfersRepo.update(db, id, {
        date: patch.date ?? saved.date,
        exchangeRate: 1,
        exchangeRateType: null,
        fromAccountId: saved.fromAccountId,
        fromAmount: amount,
        fromCurrency: saved.fromCurrency,
        note: patch.details ?? saved.note,
        toAccountId: saved.toAccountId,
        toAmount: amount,
        toCurrency: saved.toCurrency,
    });
});

const nothing = Effect.void;

/** Writes one change and returns what to do about it once every other one is in too. */
const carryOut = Effect.fn("OriPlan.carryOut")(function* carryOut(db: Database, write: EntryWrite) {
    if (write.do === "add") {
        const { draft } = write;
        if (draft.kind === "transfer") {
            const legs = savableTransfer(draft);
            if (legs === null) {
                return yield* new OriPlanStale();
            }
            const id = yield* transfersRepo.create(db, {
                date: draft.date,
                exchangeRate: 1,
                exchangeRateType: null,
                fromAccountId: legs.from.id,
                fromAmount: draft.amount,
                fromCurrency: draft.currency,
                note: draft.details ?? "",
                toAccountId: legs.to.id,
                toAmount: draft.amount,
                toCurrency: draft.currency,
            });
            return Effect.sync(() => freshEntries.mark(id, draft.date));
        }
        const filing = savableEntry(draft);
        if (filing === null) {
            return yield* new OriPlanStale();
        }
        const { kept } = write;
        const commit: EntryCommit = {
            attachments:
                kept === undefined || kept.imageUri === null
                    ? []
                    : [{ id: null, imageKey: null, imageUri: kept.imageUri, name: null }],
            db,
            draft: { ...voiceEntryDraft(draft, filing.categoryId), receipt: kept?.receipt },
            pendingCategory: filing.pendingCategory ?? undefined,
            source: kept === undefined ? "voice" : "scan",
        };
        const id = yield* writeEntry(commit);
        if (draft.recurrence !== null) {
            yield* backfillRecurring(db, id);
        }
        return noteSavedEntry(commit, id);
    }
    const { item } = write;
    if (write.do === "edit") {
        if (item.kind === "transfer") {
            yield* editTransfer(db, item.id, write.patch);
            return nothing;
        }
        const { income, planMoved } = yield* editEntry(db, item.id, write.patch);
        return Effect.sync(() => {
            captureEntrySaved({ income, mode: "edit", source: "voice" });
            if (planMoved) {
                captureInstallmentPlanSaved({ mode: "edit", source: "entry" });
            }
        });
    }
    yield* item.kind === "transfer" ? transfersRepo.softDelete(db, item.id) : transactionsRepo.remove(db, item.id);
    return Effect.sync(() => {
        freshEntries.settle(item.id);
        trackUsage("item_deleted", { kind: item.kind });
    });
});

const carryOutAny = Effect.fnUntraced(function* carryOutAny(db: Database, write: PlanWrite, logo: BrandLogo) {
    if (isEntryWrite(write)) {
        return yield* carryOut(db, write);
    }
    return yield* isSetupWrite(write) ? carryOutSetup(db, write, logo) : carryOutMoney(db, write);
});

type PlanLogos = ReadonlyMap<PlanWrite, NonNullable<BrandLogo>>;

const NO_LOGOS: PlanLogos = new Map();

/**
 * The logos the new accounts take. Fetched ahead of the write, which nothing may hold up. A brand that was looked up
 * came late, so its picture is not waited for: `dressNewAccounts` brings it.
 */
export const fetchPlanLogos = Effect.fn("OriPlan.fetchLogos")(function* fetchPlanLogos(writes: readonly PlanWrite[]) {
    const found = yield* Effect.all(
        writes.map((write) =>
            write.do === "addAccount" && write.brand !== null
                ? (write.company === null ? pickLogoInTime : pickKeptLogo)(write.brand.domain).pipe(
                      Effect.map((logo) => [write, logo] as const)
                  )
                : Effect.succeed([write, null] as const)
        ),
        { concurrency: "unbounded" }
    );
    return new Map(found.flatMap(([write, logo]) => (logo === null ? [] : [[write, logo] as const])));
});

/** What a plan did, for its Undo. */
export interface SavedPlan {
    /** The changes a save of which was already here, so they were not reported again nor are they undone. */
    already: readonly string[];
    changes: readonly RowChange[];
    /** Of the chat it was proposed in, so an undo is reported too. */
    reported: { chat: OriChat; outcomes: readonly OriOutcome[] } | null;
    settings: readonly SettingWrite[];
}

/** All of it or none: a change that cannot be written takes the ones before it back out. */
export const saveOriPlan = Effect.fn("OriPlan.save")(function* saveOriPlan(
    db: Database,
    writes: readonly PlanWrite[],
    locked: boolean,
    logos: PlanLogos = NO_LOGOS,
    source?: OriPlanSource
) {
    const {
        changes,
        value: { after, already, outcomes, settings },
    } = yield* recordLedgerChange(
        db,
        Effect.gen(function* write() {
            const plan = yield* readPlanSource(db, writes, source);
            // Read again where nothing else can write: a fee or a split added since would be lost under the change.
            const ledger = readOriPlanLedger(db, yield* DateTime.nowAsDate, NO_PENDING_DELETES);
            const fresh = plan.steps.map((step) => step.write);
            if (!stillReads(fresh, ledger, locked)) {
                return yield* new OriPlanStale();
            }
            // Settings last, so the rest is written in the currency it was read in.
            const ordered = [
                ...plan.steps.filter((step) => !isSettingWrite(step.write)),
                ...plan.steps.filter((step) => isSettingWrite(step.write)),
            ];
            // In order: two new entries may both need the same new category.
            const pending = yield* Effect.all(
                ordered.map(({ rowIds, write: change }) =>
                    carryOutAny(db, change, logos.get(change) ?? null).pipe(Effect.provideService(RowIds, rowIds))
                )
            );
            return {
                after: pending,
                already: plan.already,
                outcomes: yield* plan.record,
                settings: fresh.filter(isSettingWrite),
            };
        })
    ).pipe(
        Effect.tapCause(() =>
            Effect.sync(() => {
                for (const { imageUri } of logos.values()) {
                    discardStoredPhoto(imageUri);
                }
            })
        )
    );
    yield* logged("Failed to finish saving a plan")(Effect.all(after, { discard: true }));
    yield* Effect.forkDetach(logged("Subscription reminder sync failed")(syncSubscriptionReminders(db)));
    if (changes.some(({ table }) => table === "installments")) {
        yield* Effect.sync(() => rearmInstallmentReminders(db));
    }
    if (source !== undefined) {
        yield* sendOutcomesSoon(db);
    }
    const reported = source === undefined ? null : { chat: source.chat, outcomes };
    return { already, changes, reported, settings } satisfies SavedPlan;
});

/** The logos that were not here when the plan was saved. Only for a brand they saw, or one that is named exactly. */
export const dressNewAccounts = (
    db: Database,
    writes: readonly PlanWrite[],
    { logos, saved }: { logos: PlanLogos; saved: SavedPlan }
) => {
    const added = saved.changes.filter(({ before, table }) => table === "accounts" && before === null);
    const missing = writes.flatMap((write) => {
        const row =
            write.do === "addAccount"
                ? added.map(({ id }) => getAccountById(db, id)).find((account) => account?.name === write.name)
                : null;
        if (write.do !== "addAccount" || !row || logos.has(write)) {
            return [];
        }
        const { brand, company, maybe } = write;
        if (brand !== null) {
            return [dressAccount(db, row, Effect.succeed(brand))];
        }
        // A question nobody answered is not a yes.
        if (company === null || maybe !== null) {
            return [];
        }
        const sure = findCompanyBrand(db, company).pipe(
            Effect.map((guess) => brandOf(company, guess ?? undefined).sure)
        );
        return [dressAccount(db, row, sure)];
    });
    return Effect.forkDetach(
        logged("Failed to put a late logo on an account")(
            Effect.all(missing, { concurrency: "unbounded", discard: true })
        )
    );
};

export const undoOriPlan = Effect.fn("OriPlan.undo")(function* undoOriPlan(
    db: Database,
    { changes, reported, settings }: SavedPlan
) {
    yield* reported === null
        ? undoLedgerChange(db, changes)
        : alongUndo(db, reported.chat, reported.outcomes, undoLedgerChange(db, changes));
    yield* undoSettings(db, settings);
    // A payment taken back is due again, and so is what an account brought back owes. A price taken back moves the
    // rest.
    if (changes.some(({ table }) => table === "transfers" || table === "accounts" || table === "installments")) {
        yield* Effect.sync(() => rearmInstallmentReminders(db));
    }
});
