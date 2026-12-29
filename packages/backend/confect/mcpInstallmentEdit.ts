import { canonicalUsd } from "@outlayr/money/canonical-usd";
import { decimalsFor } from "@outlayr/money/currency";
import { effectiveAllocations, feesOf } from "@outlayr/money/installment-books";
import { paidPrincipal } from "@outlayr/money/installment-edit";
import { dayStart, isoDay, wallMidnight } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";
import { isBalanced } from "@outlayr/money/split";
import { isRealSplit } from "@outlayr/money/split-draft";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { InstallmentsDoc, TransactionsDoc } from "./_generated/docs";
import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import installmentsTable from "./_generated/tables/installments";
import transactionsTable from "./_generated/tables/transactions";
import transactionSplitsTable from "./_generated/tables/transactionSplits";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { dieAsConvexError } from "./lib/convexError";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { insertEntryRow } from "./lib/mcpEntryWrite";
import { handleErrors, managementError, requirePro, writeRates } from "./lib/mcpManagement";
import { isoTimestamp, matchesFiledTime } from "./lib/mcpTimestamp";
import { ruleLook } from "./lib/merchantRules";
import { seqCounter } from "./lib/syncGuards";
import { emitEntriesFiled } from "./lib/webhookEvents";
import { positiveAmount } from "./mcpAccountFunctions";
import { keyedLocalId, MCP_DEVICE_ID } from "./mcpEntries";
import { canonicalMoved, entryChanged, entryPatch, keptRate, resolveEntryEdit } from "./mcpEntries.impl";
import { installmentBooks, installmentStandings } from "./mcpInstallmentFunctions";
import type { StandingBooks } from "./mcpInstallmentFunctions";
import { checkName, dueInstant, entryById, purchaseEntry, purchaseInstant } from "./mcpInstallmentPurchase";
import type { LedgerClock } from "./mcpInstallmentPurchase";
import { zoneOffset } from "./mcpLedger.impl";
import type { UpdateInstallmentPlanInput } from "./mcpManagement";
import spec from "./mcpManagement.spec";

type AskedInstallment = NonNullable<(typeof UpdateInstallmentPlanInput.installments)["Type"]>[number];
type AskedPurchase = NonNullable<(typeof UpdateInstallmentPlanInput.purchase)["Type"]>;
type Plan = ReturnType<typeof installmentStandings>["plans"][number];
type Changes = Effect.Success<ReturnType<typeof installmentChanges>>;
type Entry = StandingBooks["transactions"][number];
interface Writing {
    clock: LedgerClock;
    issueSeq: () => number;
    lookup: Effect.Success<ReturnType<typeof writeRates>>;
    userId: string;
}

const planIn = (books: StandingBooks, clock: LedgerClock, planId: string) =>
    installmentStandings(books, clock).plans.find((each) => each.view.id === planId);

const installmentChanges = Effect.fn("McpInstallments.installmentChanges")(function* installmentChanges(
    asked: readonly AskedInstallment[],
    stored: readonly InstallmentsDoc[],
    { view }: Plan,
    { offsetAt }: LedgerClock
) {
    const { currency } = view;
    const changes = new Map<string, { amount: number; dueDate: number; fee: number | null }>();
    for (const wanted of asked) {
        const row = stored.find((each) => each.localId === wanted.installmentId);
        const shown = view.installments.find((each) => each.id === wanted.installmentId);
        if (!row || !shown) {
            return yield* managementError(
                `Installment ${wanted.installmentId} is not in this plan, or was deleted. Read list_installments again.`
            );
        }
        if (changes.has(row.localId)) {
            return yield* managementError("Name each installment only once.");
        }
        const fee = wanted.fee ? yield* positiveAmount(wanted.fee, currency, "installment fee") : wanted.fee;
        const change = {
            amount:
                wanted.amount === undefined
                    ? row.amount
                    : yield* positiveAmount(wanted.amount, currency, "installment amount"),
            dueDate:
                wanted.dueDate === undefined || wanted.dueDate.trim() === shown.dueDate
                    ? row.dueDate
                    : yield* dueInstant(wanted.dueDate, offsetAt),
            fee: fee === undefined || fee === roundMoney(shown.fee, decimalsFor(currency)) ? null : fee,
        };
        if (change.amount !== row.amount || change.dueDate !== row.dueDate || change.fee !== null) {
            changes.set(row.localId, change);
        }
    }
    return changes;
});

const purchaseChange = Effect.fn("McpInstallments.purchaseChange")(function* purchaseChange(
    asked: AskedPurchase,
    purchase: TransactionsDoc,
    planCurrency: string,
    entries: readonly TransactionsDoc[],
    user: { scopes: readonly string[]; userId: string },
    clock: LedgerClock
) {
    if (entries.some((row) => row.feeForId === purchase.localId)) {
        return yield* managementError("This purchase has a card fee. Edit it in the Outlayr app.");
    }
    if ((purchase.recurringType ?? 0) > 0) {
        return yield* managementError("This purchase repeats. Edit it in the Outlayr app.");
    }
    const currency = purchase.currency ?? planCurrency;
    const time = { date: asked.date, timestamp: asked.timestamp };
    const edit = yield* resolveEntryEdit(
        purchase,
        {
            amount:
                asked.amount === undefined
                    ? undefined
                    : yield* positiveAmount(asked.amount, currency, "purchase amount"),
            categoryId: asked.categoryId,
            currency,
            note: asked.name === undefined ? undefined : yield* checkName(asked.name.trim()),
            timestamp: matchesFiledTime(purchase, time, clock.offsetAt)
                ? undefined
                : isoTimestamp((yield* purchaseInstant(time, clock)).purchasedAt),
        },
        user,
        clock.now,
        clock.offsetAt
    );
    return entryChanged(purchase, edit) ? edit : null;
});

/** Payments cover the oldest installment first, so moving one or lowering its amount can take money off a paid one. */
const checkPayments = Effect.fn("McpInstallments.checkPayments")(function* checkPayments(before: Plan, after: Plan) {
    const { currency } = after.view;
    for (const row of before.view.installments) {
        const kept = after.view.installments.find((each) => each.id === row.id)?.paid ?? 0;
        if (kept < row.paid) {
            return yield* managementError(
                `The installment due ${row.dueDate} (${row.id}) has ${row.paid} ${currency} paid toward it, and this edit would leave ${kept} ${currency} there. Payments cover the installment due first, fees included. Nothing was saved. Keep its amount, fee and place in the schedule, or have the user correct the payment in the Outlayr app first.`
            );
        }
    }
});

const checkDates = Effect.fn("McpInstallments.checkDates")(function* checkDates(before: Plan, after: Plan) {
    const early = ({ view }: Plan, id: string) => {
        const row = view.installments.find((each) => each.id === id);
        return row !== undefined && view.purchaseDate !== null && row.dueDate < view.purchaseDate;
    };
    const moved = after.view.installments.find((row) => early(after, row.id) && !early(before, row.id));
    if (moved) {
        return yield* managementError(
            `The installment due ${moved.dueDate} (${moved.id}) would come before the purchase (${after.view.purchaseDate}). Pass a later dueDate for it in the same call.`
        );
    }
});

/** A plan only takes payments made since its purchase day, the same day create_installment_purchase starts from. */
const checkPurchaseDay = Effect.fn("McpInstallments.checkPurchaseDay")(function* checkPurchaseDay(
    books: StandingBooks,
    { accountId, id: planId }: Plan["view"],
    purchasedAt: number,
    { offsetAt }: LedgerClock
) {
    const linked = new Set(
        effectiveAllocations(books)
            .applied.filter((row) => row.planId === planId)
            .map((row) => row.transferId)
    );
    const day = isoDay(purchasedAt, offsetAt(purchasedAt));
    const opens = dayStart(wallMidnight(day), offsetAt);
    const earlier = books.transfers.find(
        (row) =>
            row.date < opens &&
            (linked.has(row.localId) || (row.installmentPlanId === planId && row.toAccountId === accountId))
    );
    if (earlier) {
        return yield* managementError(
            `A payment of ${earlier.toAmount} ${earlier.toCurrency} (${earlier.localId}) already counts toward this plan and was made before ${day}. Nothing was saved. Use an earlier purchase date, or have the user correct the payment in the Outlayr app first.`
        );
    }
});

/** Refuses a price below what was already paid of it, or that the purchase's category split would not add up to. */
const checkPrice = Effect.fn("McpInstallments.checkPrice")(function* checkPrice(
    before: Plan,
    amount: number,
    purchase: TransactionsDoc
) {
    const { currency } = before.view;
    const priceCurrency = purchase.currency ?? currency;
    const paid = paidPrincipal(before.rows, currency);
    if (priceCurrency === currency && amount < paid) {
        return yield* managementError(
            `The user already paid ${paid} ${currency} of this purchase, so its price cannot be less than that. Nothing was saved.`
        );
    }
    const parts = yield* (yield* DatabaseReader)
        .table(transactionSplitsTable)
        .index("by_user_and_transactionId", (q) =>
            q.eq("userId", purchase.userId).eq("transactionId", purchase.localId)
        )
        .collect();
    const split = parts.filter((row) => row.deletedAt === null);
    if (isRealSplit(split) && !isBalanced(amount, split, decimalsFor(priceCurrency))) {
        return yield* managementError(
            "This purchase is split between categories, and the parts would not add up to the new price. Change the price in the Outlayr app."
        );
    }
});

const checkPurchase = Effect.fn("McpInstallments.checkPurchase")(function* checkPurchase(
    before: Plan,
    books: StandingBooks,
    purchase: TransactionsDoc,
    edit: { amount: number; date: number },
    clock: LedgerClock
) {
    if (edit.amount !== purchase.amount) {
        yield* checkPrice(before, edit.amount, purchase);
    }
    if (edit.date > purchase.date) {
        yield* checkPurchaseDay(books, before.view, edit.date, clock);
    }
});

const stamp = (row: { updatedAt: number }, { clock, issueSeq }: Writing) => ({
    deviceId: MCP_DEVICE_ID,
    seq: issueSeq(),
    updatedAt: Math.max(clock.now, row.updatedAt + 1),
});

const refrozen = (
    row: TransactionsDoc,
    { amount, currency, date }: { amount: number; currency: string; date: number },
    { lookup }: Writing
) =>
    canonicalUsd(lookup, {
        ...keptRate(row, currency),
        amount,
        currency,
        date: DateTime.toDate(DateTime.makeUnsafe(date)),
        displayCurrency: currency,
    });

/** Leaves an installment charging exactly `fee`: on the newest of the charges it has, or on a new one. */
const writeFee = Effect.fn("McpInstallments.writeFee")(function* writeFee(
    fee: number,
    charges: readonly TransactionsDoc[],
    fresh: { accountId: string; categoryId: string | null; currency: string; installmentId: string; note: string },
    writing: Writing
) {
    const {
        clock: { now, offsetAt },
        issueSeq,
        lookup,
        userId,
    } = writing;
    const entries = (yield* DatabaseWriter).table(transactionsTable);
    const [current, ...extra] = charges.toSorted((a, b) => b.date - a.date);
    const kept = fee > 0 ? current : undefined;
    const written: Entry[] = [];
    for (const row of kept || !current ? extra : [current, ...extra]) {
        const patch = { ...stamp(row, writing), deletedAt: now };
        yield* entries.patch(row._id, patch);
        written.push({ ...row, ...patch });
    }
    if (kept) {
        const frozen = yield* refrozen(kept, { amount: fee, currency: fresh.currency, date: kept.date }, writing);
        const patch = { ...stamp(kept, writing), ...frozen, amount: fee };
        yield* entries.patch(kept._id, patch);
        written.push({ ...kept, ...patch });
    }
    if (kept || fee === 0) {
        return { filed: null, written };
    }
    const seq = issueSeq();
    const localId = yield* keyedLocalId(userId, `${fresh.installmentId}:fee:${seq}`);
    yield* insertEntryRow({
        ...fresh,
        amount: fee,
        categoryName: null,
        date: now,
        details: null,
        income: false,
        localId,
        look: ruleLook(null),
        lookup,
        now,
        offsetAt,
        seq,
        userId,
    });
    const filed = yield* entryById(userId, localId);
    return { filed, written: filed ? [...written, filed] : written };
});

const writeInstallments = Effect.fn("McpInstallments.writeInstallments")(function* writeInstallments(
    stored: readonly InstallmentsDoc[],
    changes: Changes,
    repriced: boolean,
    writing: Writing
) {
    const installments = (yield* DatabaseWriter).table(installmentsTable);
    const resized = stored.filter((row) => (changes.get(row.localId)?.amount ?? row.amount) !== row.amount);
    // Amounts changed together only add up together, so like a whole-plan edit in the app they open a new era on
    // every row: an edit another device made to the old schedule cannot land among them.
    const together = resized.length > 1 || (resized.length === 1 && repriced);
    const written = new Map<string, StandingBooks["installments"][number]>();
    for (const row of stored) {
        const change = changes.get(row.localId);
        if (!change && !together) {
            continue;
        }
        const { amount, dueDate } = change ?? row;
        const envelope = stamp(row, writing);
        // A fee is its own entry. The fresh seq alone moves the plan's version, even when the fee was removed.
        const patch =
            together || amount !== row.amount || dueDate !== row.dueDate
                ? {
                      ...envelope,
                      amount,
                      dueDate,
                      ...(together && { restoredAt: Math.max(writing.clock.now, (row.restoredAt ?? 0) + 1) }),
                  }
                : { seq: envelope.seq };
        yield* installments.patch(row._id, patch);
        written.set(row.localId, { ...row, ...patch });
    }
    return written;
});

export const updateInstallmentPlan = FunctionImpl.make(spec, "updateInstallmentPlan", (args) =>
    Effect.gen(function* run() {
        const { expectedVersion, planId, user } = args;
        const { userId } = user;
        yield* requirePro(userId);
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);
        const clock = { now, offsetAt };
        const books = yield* installmentBooks(userId);
        const before = planIn(books, clock, planId);
        if (!before) {
            return yield* managementError("Installment plan not found. Use an id from list_installments.");
        }
        const { accountId, currency } = before.view;
        const purchase = books.transactions.find((row) => row.localId === before.view.purchaseId) ?? null;
        if (args.purchase !== undefined && purchase === null) {
            return yield* managementError("This plan's purchase was deleted, so only its installments can change.");
        }
        const stored = books.installments.filter((row) => row.deletedAt === null && row.planId === planId);
        const changes = yield* installmentChanges(args.installments ?? [], stored, before, clock);
        const edit =
            args.purchase && purchase
                ? yield* purchaseChange(args.purchase, purchase, currency, books.transactions, user, clock)
                : null;
        if (changes.size === 0 && edit === null) {
            // A retry lands here too: the plan already reads as asked, whatever version it has by now.
            return {
                plan: before.view,
                purchase: purchase === null ? null : purchaseEntry(purchase, currency, offsetAt),
            };
        }
        if (before.view.version !== expectedVersion) {
            return yield* managementError("Installment plan changed. Read list_installments and try again.");
        }
        if (purchase && edit) {
            yield* checkPurchase(before, books, purchase, edit, clock);
        }

        const counter = yield* seqCounter(userId);
        let seq = counter.nextSeq;
        const writing: Writing = {
            clock,
            issueSeq: () => {
                const issued = seq;
                seq += 1;
                return issued;
            },
            lookup: yield* writeRates(),
            userId,
        };
        const entries = new Map<string, Entry>(books.transactions.map((row) => [row.localId, row]));
        const dates: number[] = [];
        if (purchase && edit) {
            const frozen = canonicalMoved(purchase, edit) ? yield* refrozen(purchase, edit, writing) : null;
            const patch = entryPatch(purchase, edit, frozen, offsetAt, writing.issueSeq(), now);
            yield* (yield* DatabaseWriter).table(transactionsTable).patch(purchase._id, patch);
            entries.set(purchase.localId, { ...purchase, ...patch });
            dates.push(purchase.date, edit.date);
        }
        const filed: TransactionsDoc[] = [];
        for (const [installmentId, { fee }] of changes) {
            if (fee !== null) {
                const saved = yield* writeFee(
                    fee,
                    feesOf(books.transactions, { accountId, currency, installmentId }),
                    {
                        accountId,
                        categoryId: (edit ?? purchase)?.categoryId ?? null,
                        currency,
                        installmentId,
                        note: args.feeName?.trim() || (edit?.note ?? before.view.name),
                    },
                    writing
                );
                for (const row of saved.written) {
                    entries.set(row.localId, row);
                    dates.push(row.date);
                }
                if (saved.filed) {
                    filed.push(saved.filed);
                }
            }
        }
        const repriced = purchase !== null && edit !== null && edit.amount !== purchase.amount;
        const written = yield* writeInstallments(stored, changes, repriced, writing);

        const edited = {
            ...books,
            installments: books.installments.map((row) => written.get(row.localId) ?? row),
            transactions: [...entries.values()],
        };
        const after = planIn(edited, clock, planId);
        if (!after) {
            return yield* managementError("Installment plan not found. Use an id from list_installments.");
        }
        // A refusal here fails the mutation, which takes back every write above.
        yield* checkPayments(before, after);
        yield* checkDates(before, after);

        yield* counter.advanceTo(seq);
        yield* scheduleCellRefresh(userId, counter.cells, dates);
        if (filed.length > 0) {
            yield* emitEntriesFiled(userId, filed, now);
        }
        yield* scheduleBudgetAlertCheck(userId);
        const bought = purchase && entries.get(purchase.localId);
        return { plan: after.view, purchase: bought ? purchaseEntry(bought, currency, offsetAt) : null };
    }).pipe(
        handleErrors,
        Effect.catchTags({
            InvalidAmount: dieAsConvexError,
            UnknownCurrency: dieAsConvexError,
            UnknownName: dieAsConvexError,
        }),
        Effect.orDie
    )
);
