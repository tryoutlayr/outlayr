import { frozenUsd } from "@outlayr/money/canonical-usd";
import { freePayments } from "@outlayr/money/installment-books";
import type { FreePayment } from "@outlayr/money/installment-books";
import { MAX_INSTALLMENT_COUNT } from "@outlayr/money/installment-draft";
import { paidParts, planPurchase, settleParts } from "@outlayr/money/installment-purchase";
import type { PaidPart } from "@outlayr/money/installment-purchase";
import { dayStart, isoDay, wallMidnight } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { AccountsDoc, TransactionsDoc } from "./_generated/docs";
import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import categoriesTable from "./_generated/tables/categories";
import installmentAllocationsTable from "./_generated/tables/installmentAllocations";
import installmentPlansTable from "./_generated/tables/installmentPlans";
import installmentsTable from "./_generated/tables/installments";
import outsidePaymentsTable from "./_generated/tables/outsidePayments";
import transactionsTable from "./_generated/tables/transactions";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { insertEntryRow } from "./lib/mcpEntryWrite";
import { createId, handleErrors, managementError, requirePro, writeRates } from "./lib/mcpManagement";
import { filedDay, isoTimestamp, resolveEntryInstant } from "./lib/mcpTimestamp";
import { ruleLook } from "./lib/merchantRules";
import { seqCounter } from "./lib/syncGuards";
import { emitEntriesFiled } from "./lib/webhookEvents";
import { positiveAmount } from "./mcpAccountFunctions";
import { dayInstant, keyedLocalId, MCP_DEVICE_ID } from "./mcpEntries";
import { installmentBooks, installmentStandings, sumMoney } from "./mcpInstallmentFunctions";
import type { StandingBooks } from "./mcpInstallmentFunctions";
import { zoneOffset } from "./mcpLedger.impl";
import type { CreateInstallmentPurchaseInput } from "./mcpManagement";
import spec from "./mcpManagement.spec";

const MAX_LISTED_PAYMENTS = 20;

type Terms = {
    [Field in "count" | "every" | "firstDueDate" | "installments" | "upfront"]?:
        | (typeof CreateInstallmentPurchaseInput)[Field]["Type"]
        | undefined;
};
export interface LedgerClock {
    now: number;
    offsetAt: OffsetAt;
}

export const entryById = Effect.fn("McpInstallments.entryById")(function* entryById(userId: string, localId: string) {
    return yield* (yield* DatabaseReader)
        .table(transactionsTable)
        .get("by_user_and_localId", userId, localId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

export const purchaseEntry = (
    row: Omit<TransactionsDoc, "_creationTime" | "_id">,
    planCurrency: string,
    offsetAt: OffsetAt
) => ({
    amount: row.amount,
    categoryId: row.categoryId,
    currency: row.currency ?? planCurrency,
    date: filedDay(row, offsetAt),
    id: row.localId,
    name: row.note,
    timestamp: isoTimestamp(row.date),
    version: row.seq,
});

const purchaseView = (
    books: StandingBooks,
    clock: LedgerClock,
    { planId, purchaseId }: { planId: string; purchaseId: string }
) => {
    const plan = installmentStandings(books, clock).plans.find((each) => each.view.id === planId);
    const purchase = books.transactions.find((row) => row.localId === purchaseId);
    if (!plan || !purchase) {
        return null;
    }
    const ofPlan = (row: { deletedAt: number | null; planId: string }) =>
        row.deletedAt === null && row.planId === planId;
    return {
        linked: books.installmentAllocations
            .filter(ofPlan)
            .map((row) => ({ amount: row.amount, paymentId: row.transferId })),
        paidOutside: sumMoney(
            books.outsidePayments.filter(ofPlan).map((row) => row.amount),
            plan.view.currency
        ),
        plan: plan.view,
        purchase: purchaseEntry(purchase, plan.view.currency, clock.offsetAt),
    };
};

const cardFor = Effect.fn("McpInstallments.cardFor")(function* cardFor(
    accounts: readonly AccountsDoc[],
    { accountId, currency }: { accountId: string; currency: string }
) {
    const account = accounts.find((row) => row.localId === accountId && row.deletedAt === null);
    if (!account || (account.archivedAt ?? null) !== null) {
        return yield* managementError("Account not found, or archived. Use an id from account_balances.");
    }
    if (account.kind !== "liability") {
        return yield* managementError("Use a liability account, such as the card or installment app that is owed.");
    }
    // A plan is owed in its account's currency, and the web form records the purchase in that one too.
    if (currency.trim().toUpperCase() !== account.currency) {
        return yield* managementError(
            `${account.name} is in ${account.currency}. Pass every amount in ${account.currency}, as the account was charged.`
        );
    }
    return account;
});

const checkCategory = Effect.fn("McpInstallments.checkCategory")(function* checkCategory(
    userId: string,
    categoryId: string | undefined
) {
    if (categoryId === undefined) {
        return null;
    }
    const category = yield* (yield* DatabaseReader)
        .table(categoriesTable)
        .get("by_user_and_localId", userId, categoryId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    if (!category || category.deletedAt !== null || category.income) {
        return yield* managementError("Expense category not found. Use an id from list_categories.");
    }
    return category;
});

export const purchaseInstant = Effect.fn("McpInstallments.purchaseInstant")(function* purchaseInstant(
    time: { date?: string | undefined; timestamp?: string | undefined },
    { now, offsetAt }: LedgerClock
) {
    const instant = yield* resolveEntryInstant(time, now, offsetAt);
    const day = isoDay(instant, offsetAt(instant));
    const opens = dayStart(wallMidnight(day), offsetAt);
    if (instant > now) {
        return yield* managementError("The purchase date has not happened yet.");
    }
    // The start of the day, so a payment made earlier that day can still be linked to it.
    const purchasedAt = time.timestamp === undefined && instant !== now ? opens : instant;
    return { day, opens, purchasedAt };
});

export const checkName = (name: string) =>
    name.length === 0 || name.length > 120
        ? managementError("Use a name of 1 to 120 characters.")
        : Effect.succeed(name);

export const dueInstant = Effect.fn("McpInstallments.dueInstant")(function* dueInstant(
    date: string,
    offsetAt: OffsetAt
) {
    yield* dayInstant(date, offsetAt);
    return dayStart(wallMidnight(date.trim()), offsetAt);
});

const planned = Effect.fn("McpInstallments.planned")(function* planned(
    { count, every, firstDueDate, installments, upfront }: Terms,
    { currency, price }: { currency: string; price: number },
    bought: { day: string; opens: number },
    offsetAt: OffsetAt
) {
    const dueAt = Effect.fn("McpInstallments.dueAt")(function* dueAt(date: string) {
        const due = yield* dueInstant(date, offsetAt);
        if (date.trim() < bought.day) {
            return yield* managementError(`An installment cannot be due before the purchase (${bought.day}).`);
        }
        return DateTime.toDate(DateTime.makeUnsafe(due));
    });
    const listed: { amount: number; dueDate: Date; fee: number }[] = [];
    for (const row of installments ?? []) {
        listed.push({
            amount: yield* positiveAmount(row.amount, currency, "installment amount"),
            dueDate: yield* dueAt(row.dueDate),
            fee: row.fee ? yield* positiveAmount(row.fee, currency, "installment fee") : 0,
        });
    }
    listed.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

    const generated = count !== undefined && every !== undefined && installments === undefined;
    const individual =
        installments !== undefined && count === undefined && every === undefined && firstDueDate === undefined;
    if (!generated && !individual) {
        return yield* managementError(
            "Pass count and every for equal installments, or installments with each due date and amount, not both."
        );
    }
    const total = count ?? listed.length;
    if (!Number.isInteger(total) || total < 1 || total > MAX_INSTALLMENT_COUNT) {
        return yield* managementError(`A purchase takes 1 to ${MAX_INSTALLMENT_COUNT} installments.`);
    }
    const down = upfront ? yield* positiveAmount(upfront, currency, "upfront payment") : 0;
    const plan = planPurchase(
        {
            count: total,
            currency,
            each: null,
            edits: Object.fromEntries(listed.map(({ amount, dueDate }, index) => [index + 1, { amount, dueDate }])),
            every: every ?? "monthly",
            firstDue: firstDueDate === undefined ? null : yield* dueAt(firstDueDate),
            price,
            purchaseDay: DateTime.toDate(DateTime.makeUnsafe(bought.opens)),
            upfront: down,
        },
        // A null zone reads the server's own calendar. The name is never used beyond that check.
        { offsetAt, timeZone: "ledger" }
    );
    if (plan.schedule === null) {
        return yield* managementError(
            plan.upfrontTooHigh
                ? "The upfront payment must be less than the purchase amount."
                : "The purchase amount is too small for that many installments."
        );
    }
    const scheduled = sumMoney(
        plan.schedule.map((row) => row.amount),
        currency
    );
    if (scheduled !== price) {
        return yield* managementError(
            `The upfront payment and installments add up to ${scheduled} ${currency}, not the ${price} ${currency} of the purchase. Put what is charged on top of the price in each installment's fee.`
        );
    }
    return {
        fees: listed.flatMap(({ fee }, index) => (fee > 0 ? [{ amount: fee, sequence: index + 1 }] : [])),
        schedule: plan.schedule,
    };
});

const paidWith = Effect.fn("McpInstallments.paidWith")(function* paidWith(
    parts: readonly PaidPart[],
    payments: readonly FreePayment[],
    paymentIds: readonly string[] | undefined,
    currency: string,
    offsetAt: OffsetAt
) {
    // Any of them may be what was paid, in one sum or late, and saving it again as paid outside would count it twice.
    if (paymentIds === undefined && parts.length > 0 && payments.length > 0) {
        const found = payments
            .slice(0, MAX_LISTED_PAYMENTS)
            .map((row) => `${row.transferId} (${row.free} ${currency} on ${isoDay(row.date, offsetAt(row.date))})`);
        const more = payments.length > found.length ? ", and older ones in search_transfers" : "";
        return yield* managementError(
            `The account already has payments since the purchase that no plan has claimed: ${found.join(", ")}${more}. Ask the user whether what was paid is among them. Then pass paymentIds with the ones to link, or an empty list if none belongs to this purchase.`
        );
    }
    const wanted = new Set(paymentIds);
    const picked = payments.filter((row) => wanted.has(row.transferId));
    const missing = [...wanted].filter((id) => !picked.some((row) => row.transferId === id));
    if (missing.length > 0) {
        return yield* managementError(
            `Cannot link ${missing.join(", ")}. A payment must be a transfer to this account, made from the day of the purchase until now, with money no plan has claimed.`
        );
    }
    const paid = settleParts(parts, picked, currency);
    if (paid.linked.length < picked.length) {
        return yield* managementError(
            "The payments named are more than what was paid. Count every installment they cover in paidInstallments, or leave out the extra ones."
        );
    }
    return paid;
});

export const createInstallmentPurchase = FunctionImpl.make(spec, "createInstallmentPurchase", (args) =>
    Effect.gen(function* run() {
        const {
            accountId,
            installments,
            paidInstallments,
            paymentIds,
            user: { userId },
        } = args;
        yield* requirePro(userId);
        const purchaseId = yield* createId(userId, "installment-purchase", args.idempotencyKey, [
            accountId,
            args.amount,
            args.currency.trim().toUpperCase(),
            args.name.trim(),
            args.categoryId ?? null,
            args.date?.trim() ?? null,
            args.timestamp ?? null,
            args.count ?? null,
            args.every ?? null,
            args.firstDueDate?.trim() ?? null,
            args.upfront ?? null,
            paidInstallments,
            args.feeName?.trim() ?? null,
            installments?.length ?? null,
            ...(installments ?? []).flatMap((row) => [row.dueDate.trim(), row.amount, row.fee ?? null]),
            paymentIds?.length ?? null,
            ...(paymentIds ?? []).toSorted((a, b) => a.localeCompare(b, "en")),
        ]);
        const planId = yield* keyedLocalId(userId, `${purchaseId}:plan`);
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);
        const books = yield* installmentBooks(userId);
        const ids = { planId, purchaseId };
        if (yield* entryById(userId, purchaseId)) {
            return (
                purchaseView(books, { now, offsetAt }, ids) ??
                (yield* managementError("The purchase or plan saved with this idempotency key was deleted."))
            );
        }

        const { currency } = yield* cardFor(books.accounts, args);
        const name = yield* checkName(args.name.trim());
        const category = yield* checkCategory(userId, args.categoryId);
        const price = yield* positiveAmount(args.amount, currency, "amount");
        const bought = yield* purchaseInstant(args, { now, offsetAt });
        const { fees, schedule } = yield* planned(args, { currency, price }, bought, offsetAt);
        const count = schedule.filter((row) => row.sequence > 0).length;
        if (!Number.isInteger(paidInstallments) || paidInstallments < 0 || paidInstallments > count) {
            return yield* managementError(`paidInstallments must be a whole number from 0 to ${count}.`);
        }
        const { purchasedAt } = bought;
        const parts = paidParts(schedule, { at: now, fees, paidBefore: paidInstallments, purchasedAt });
        const payments = freePayments(books, accountId, { since: bought.opens, until: now });
        const paid = yield* paidWith(parts, payments, paymentIds, currency, offsetAt);

        const lookup = yield* writeRates();
        const counter = yield* seqCounter(userId);
        const writer = yield* DatabaseWriter;
        let seq = counter.nextSeq;
        const stamp = Effect.fn("McpInstallments.stamp")(function* stamp(key: string) {
            const localId = yield* keyedLocalId(userId, `${purchaseId}:${key}`);
            const row = { deletedAt: null, deviceId: MCP_DEVICE_ID, localId, seq, updatedAt: now, userId };
            seq += 1;
            return row;
        });
        const spend = Effect.fn("McpInstallments.spend")(function* spend(entry: {
            amount: number;
            date: number;
            installmentId?: string;
            localId: string;
            note: string;
        }) {
            yield* insertEntryRow({
                ...entry,
                accountId,
                categoryId: category?.localId ?? null,
                categoryName: category?.name ?? null,
                currency,
                details: null,
                income: false,
                look: ruleLook(null),
                lookup,
                now,
                offsetAt,
                seq,
                userId,
            });
            seq += 1;
            return yield* entryById(userId, entry.localId);
        });

        const entries = [yield* spend({ amount: price, date: purchasedAt, localId: purchaseId, note: name })];
        const plan = { ...(yield* stamp("plan")), accountId, dateCreated: now, transactionId: purchaseId };
        yield* writer.table(installmentPlansTable).insert(plan);
        const rows = [];
        for (const { amount, dueDate, sequence } of schedule) {
            const row = { ...(yield* stamp(`${sequence}`)), amount, dueDate: dueDate.getTime(), planId, sequence };
            yield* writer.table(installmentsTable).insert(row);
            rows.push(row);
        }
        const outside = [];
        for (const [index, { amount, date }] of paid.outside.entries()) {
            const { amountUsd } = yield* frozenUsd(
                lookup,
                amount,
                currency,
                DateTime.toDate(DateTime.makeUnsafe(date))
            );
            const row = { ...(yield* stamp(`outside:${index}`)), amount, amountUsd, date, planId };
            yield* writer.table(outsidePaymentsTable).insert(row);
            outside.push(row);
        }
        const linked = [];
        for (const { amount, transferId } of paid.linked) {
            const row = { ...(yield* stamp(`link:${transferId}`)), amount, dateCreated: now, planId, transferId };
            yield* writer.table(installmentAllocationsTable).insert(row);
            linked.push(row);
        }
        for (const { amount, sequence } of fees) {
            const due = rows.find((row) => row.sequence === sequence);
            if (due) {
                entries.push(
                    yield* spend({
                        amount,
                        date: Math.min(due.dueDate, now),
                        installmentId: due.localId,
                        localId: yield* keyedLocalId(userId, `${purchaseId}:fee:${sequence}`),
                        note: args.feeName?.trim() || name,
                    })
                );
            }
        }

        const saved = entries.filter((row) => row !== null);
        yield* counter.advanceTo(seq);
        yield* scheduleCellRefresh(
            userId,
            counter.cells,
            [...saved, ...outside].map((row) => row.date)
        );
        yield* emitEntriesFiled(userId, saved, now);
        yield* scheduleBudgetAlertCheck(userId);
        const after = {
            ...books,
            installmentAllocations: [...books.installmentAllocations, ...linked],
            installmentPlans: [...books.installmentPlans, plan],
            installments: [...books.installments, ...rows],
            outsidePayments: [...books.outsidePayments, ...outside],
            transactions: [...books.transactions, ...saved],
        };
        return purchaseView(after, { now, offsetAt }, ids) ?? (yield* managementError("Account not found."));
    }).pipe(handleErrors, Effect.orDie)
);
