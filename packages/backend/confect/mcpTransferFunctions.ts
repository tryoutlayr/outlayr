import { effectiveAllocations } from "@outlayr/money/installment-books";
import { DAY_MS, filedOn, wallMidnight, zoneCalendar } from "@outlayr/money/ledger-zone";
import {
    carriedUsd,
    chargedFees,
    feeColumns,
    feeSideOf,
    freezeTransfer,
    keptTransferFees,
    legColumns,
} from "@outlayr/money/transfer-row";
import type { TransferInput } from "@outlayr/money/transfer-row";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { AccountsDoc, InstallmentAllocationsDoc, TransactionsDoc, TransfersDoc } from "./_generated/docs";
import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import installmentAllocationsTable from "./_generated/tables/installmentAllocations";
import installmentPlansTable from "./_generated/tables/installmentPlans";
import transactionsTable from "./_generated/tables/transactions";
import transfersTable from "./_generated/tables/transfers";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { handleErrors, managementError, requirePro, writeRates } from "./lib/mcpManagement";
import { filedDay, isoTimestamp, matchesFiledTime, resolveEntryInstant } from "./lib/mcpTimestamp";
import { seqCounter } from "./lib/syncGuards";
import { accountRows, positiveAmount } from "./mcpAccountFunctions";
import { dayInstant, fold, MCP_DEVICE_ID } from "./mcpEntries";
import { zoneOffset } from "./mcpLedger.impl";
import type { UpdateTransferInput } from "./mcpManagement";
import spec from "./mcpManagement.spec";

const asDate = (ms: number) => DateTime.toDate(DateTime.makeUnsafe(ms));
type Fee = TransactionsDoc & { accountId: string | null };
type Patch = typeof UpdateTransferInput.patch.Type;

const contextFor = Effect.fn("McpTransfers.contextFor")(function* contextFor(userId: string) {
    const now = yield* Clock.currentTimeMillis;
    const offsetAt = yield* zoneOffset(userId, now);
    const accounts = new Map((yield* accountRows(userId)).map((row) => [row.localId, row]));
    return { accounts, now, offsetAt };
});
type Context = Effect.Success<ReturnType<typeof contextFor>>;

const linksFor = Effect.fn("McpTransfers.linksFor")(function* linksFor({ userId, localId }: TransfersDoc) {
    const reader = yield* DatabaseReader;
    const [fees, allocations] = yield* Effect.all(
        [
            reader
                .table(transactionsTable)
                .index("by_user_and_transferId", (q) => q.eq("userId", userId).eq("transferId", localId))
                .collect(),
            reader
                .table(installmentAllocationsTable)
                .index("by_user_and_transferId", (q) => q.eq("userId", userId).eq("transferId", localId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    return {
        allocations: allocations.filter((item) => item.deletedAt === null),
        fees: fees
            .filter((item) => item.deletedAt === null)
            .map((item) => ({ ...item, accountId: item.accountId ?? null })),
    };
});

const transferView = Effect.fn("McpTransfers.transferView")(function* transferView(
    row: TransfersDoc,
    { accounts, offsetAt }: Context
) {
    const { allocations, fees } = yield* linksFor(row);
    return {
        allocations: allocations.map(({ amount, planId }) => ({ amount, planId })),
        amount: row.fromAmount,
        currency: row.fromCurrency,
        date: filedDay(row, offsetAt),
        fees: fees.map((fee) => ({
            accountId: fee.accountId,
            amount: fee.amount,
            currency: fee.currency,
            id: fee.localId,
            note: fee.note,
            side: feeSideOf(row, fee),
        })),
        from: accounts.get(row.fromAccountId)?.name ?? null,
        fromAccountId: row.fromAccountId,
        id: row.localId,
        installmentPlanId: row.installmentPlanId ?? null,
        note: row.note,
        splitForId: row.splitForId ?? null,
        timestamp: isoTimestamp(row.date),
        to: accounts.get(row.toAccountId)?.name ?? null,
        toAccountId: row.toAccountId,
        toAmount: row.toAmount,
        toCurrency: row.toCurrency,
        version: row.seq,
    };
});

export const searchTransfers = FunctionImpl.make(spec, "searchTransfers", (args) =>
    Effect.gen(function* run() {
        const {
            cursor,
            from: start,
            fromAccountId,
            limit = 50,
            minAmount,
            maxAmount,
            query,
            to: end,
            toAccountId,
            user: { userId },
        } = args;
        const context = yield* contextFor(userId);
        const { offsetAt } = context;
        const from = start?.trim();
        const to = end?.trim();
        for (const day of [from, to]) {
            if (day !== undefined) {
                yield* dayInstant(day, offsetAt);
            }
        }
        const term = fold(query ?? "");
        const numItems = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.trunc(limit))) : 50;
        const { page, isDone, continueCursor } = yield* (yield* DatabaseReader)
            .table(transfersTable)
            .index(
                "by_user_and_deletedAt_and_date",
                (q) => {
                    const live = q.eq("userId", userId).eq("deletedAt", null);
                    // Include all possible UTC offsets, then check the exact ledger day.
                    const after = from === undefined ? live : live.gte("date", wallMidnight(from) - DAY_MS);
                    return to === undefined ? after : after.lt("date", wallMidnight(to) + 2 * DAY_MS);
                },
                "desc"
            )
            .paginate({ cursor: cursor ?? null, numItems });
        const matches = page.filter((row) => {
            const day = filedDay(row, offsetAt);
            return (
                (from === undefined || day >= from) &&
                (to === undefined || day <= to) &&
                (fromAccountId === undefined || fromAccountId === row.fromAccountId) &&
                (toAccountId === undefined || toAccountId === row.toAccountId) &&
                (minAmount === undefined || row.fromAmount >= minAmount) &&
                (maxAmount === undefined || row.fromAmount <= maxAmount) &&
                fold(row.note).includes(term)
            );
        });
        const transfers = yield* Effect.all(
            matches.map((row) => transferView(row, context)),
            { concurrency: "unbounded" }
        );
        return { nextCursor: isDone ? null : continueCursor, transfers };
    }).pipe(handleErrors, Effect.orDie)
);

// Accounts can change currency after the transfer. Keep the historical currency with each original account.
const currencyFor = Effect.fn("McpTransfers.currencyFor")(function* currencyFor(
    row: TransfersDoc,
    accounts: Map<string, AccountsDoc>,
    id: string
) {
    if (id === row.fromAccountId) {
        return row.fromCurrency;
    }
    if (id === row.toAccountId) {
        return row.toCurrency;
    }
    const account = accounts.get(id);
    if (!account || account.deletedAt !== null || account.archivedAt != null) {
        return yield* managementError("Choose an active account.");
    }
    return account.currency;
});

const editedLegs = Effect.fn("McpTransfers.editedLegs")(function* editedLegs(
    row: TransfersDoc,
    patch: Patch,
    { accounts }: Context
) {
    const fromAccountId = patch.fromAccountId ?? row.fromAccountId;
    const toAccountId = patch.toAccountId ?? row.toAccountId;
    if (fromAccountId === toAccountId) {
        return yield* managementError("Choose two different accounts for a transfer.");
    }
    const fromCurrency = yield* currencyFor(row, accounts, fromAccountId);
    const toCurrency = yield* currencyFor(row, accounts, toAccountId);
    const swapped = fromAccountId === row.toAccountId && toAccountId === row.fromAccountId;
    const sent = {
        amount: row.fromAmount,
        currency: row.fromCurrency,
        amountUsd: row.fromAmountUsd,
        date: asDate(row.date),
    };
    const received = {
        amount: row.toAmount,
        currency: row.toCurrency,
        amountUsd: row.toAmountUsd,
        date: asDate(row.date),
    };
    const from = swapped ? received : sent;
    const to = swapped ? sent : received;
    const crossed = fromCurrency !== toCurrency;
    // A same-currency transfer can arrive short, so a new sent amount only carries over when it arrived whole.
    const mirror =
        !crossed && (fromCurrency !== from.currency || toCurrency !== to.currency || from.amount === to.amount);
    if (patch.amount === undefined && fromCurrency !== from.currency) {
        return yield* managementError("Supply amount in the new source currency.");
    }
    if (crossed && patch.toAmount === undefined && toCurrency !== to.currency) {
        return yield* managementError("Supply toAmount in the new destination currency.");
    }
    const fromAmount =
        patch.amount === undefined ? from.amount : yield* positiveAmount(patch.amount, fromCurrency, "amount");
    const arrival = mirror ? fromAmount : to.amount;
    const toAmount =
        patch.toAmount === undefined ? arrival : yield* positiveAmount(patch.toAmount, toCurrency, "toAmount");
    const repriced =
        fromCurrency !== row.fromCurrency ||
        toCurrency !== row.toCurrency ||
        fromAmount !== row.fromAmount ||
        toAmount !== row.toAmount;
    const rate = crossed ? toAmount / fromAmount : 1;
    const rateType = crossed ? "custom" : null;
    const legs = {
        exchangeRate: repriced ? rate : row.exchangeRate,
        exchangeRateType: repriced ? rateType : row.exchangeRateType,
        fromAccountId,
        fromAmount,
        fromCurrency,
        toAccountId,
        toAmount,
        toCurrency,
    };
    return { from, legs, swapped, to };
});

// A link that already stopped counting must not block the edit that would bring it back.
const requirePlansStayPaid = Effect.fn("McpTransfers.requirePlansStayPaid")(function* requirePlansStayPaid(
    row: TransfersDoc,
    legs: { toAccountId: string; toAmount: number; toCurrency: string },
    allocations: readonly InstallmentAllocationsDoc[],
    { accounts }: Context
) {
    const planIds = new Set([row.installmentPlanId, ...allocations.map((item) => item.planId)]);
    const plans = (yield* DatabaseReader).table(installmentPlansTable);
    const found = yield* Effect.all(
        [...planIds]
            .filter((id) => id != null)
            .map((id) =>
                plans
                    .get("by_user_and_localId", row.userId, id)
                    .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }))
            ),
        { concurrency: "unbounded" }
    );
    const installmentPlans = found.filter((plan) => plan !== null);
    const paidByPlan = (transfer: TransfersDoc) =>
        effectiveAllocations({
            accounts: [...accounts.values()],
            installmentAllocations: allocations,
            installmentPlans,
            transfers: [transfer],
        }).paidByPlan;
    const paidAfter = paidByPlan({ ...row, ...legs });
    const underpaid = [...paidByPlan(row)].some(([planId, paid]) => (paidAfter.get(planId) ?? 0) < paid);
    // A payment recorded for one plan stores no share, so correcting its amount corrects what the plan was paid.
    const unlinked =
        legs.toAccountId !== row.toAccountId &&
        installmentPlans.some(
            (plan) =>
                plan.deletedAt === null && plan.localId === row.installmentPlanId && plan.accountId === row.toAccountId
        );
    if (unlinked || underpaid) {
        return yield* managementError(
            "This transfer pays installments. Keep its destination account and an arriving amount that covers them."
        );
    }
});

const editFees = Effect.fn("McpTransfers.editFees")(function* editFees(
    existing: readonly Fee[],
    route: { toAccountId: string },
    patch: Patch,
    input: TransferInput
) {
    const fees: NonNullable<TransferInput["fees"]> = {};
    for (const side of ["source", "destination"] as const) {
        const wanted = side === "source" ? patch.sourceFee : patch.destinationFee;
        const currency = side === "source" ? input.fromCurrency : input.toCurrency;
        const [previous, extra] = existing.filter((fee) => feeSideOf(route, fee) === side);
        if (wanted === undefined && previous) {
            // Concurrent offline writes can leave two fees on a side. Reconciliation retains only one.
            if (extra) {
                return yield* managementError(
                    `Multiple ${side} fees found. Set ${side}Fee to the replacement amount in ${currency} or null to clear them.`
                );
            }
            if (previous.currency !== null && previous.currency !== currency) {
                return yield* managementError(`Specify or clear the ${side} fee in the new currency.`);
            }
            fees[side] = { amount: previous.amount, note: previous.note };
        } else if (wanted != null) {
            fees[side] = { amount: yield* positiveAmount(wanted, currency, "fee"), note: previous?.note ?? "" };
        }
    }
    return fees;
});

const writeFees = Effect.fn("McpTransfers.writeFees")(function* writeFees(
    row: TransfersDoc,
    input: TransferInput,
    existing: readonly Fee[],
    route: { toAccountId: string },
    feesUsd: ReadonlyMap<string, number | null>,
    filed: { day: number; month: number },
    { now, offsetAt }: Context,
    firstSeq: number
) {
    const writer = (yield* DatabaseWriter).table(transactionsTable);
    const charged = chargedFees(input);
    const kept = keptTransferFees(route, existing, charged);
    const filing = { calendar: zoneCalendar(offsetAt), now: asDate(now) };
    let seq = firstSeq;
    for (const { fee, side } of charged) {
        const previous = kept.get(side);
        const columns = feeColumns(input, side, fee, feesUsd.get(side) ?? null, filing);
        const stored = previous ? { ...previous, date: asDate(previous.date) } : null;
        const amountUsd = carriedUsd(stored, fee.amount, columns.currency, input.date) ?? columns.amountUsd;
        if (amountUsd === null) {
            return yield* managementError("No exchange rate is available for this transfer fee.");
        }
        const change = {
            ...columns,
            ...filed,
            amountUsd,
            date: input.date.getTime(),
            deviceId: MCP_DEVICE_ID,
            seq,
            updatedAt: previous ? Math.max(now, previous.updatedAt + 1) : now,
        };
        yield* previous
            ? writer.patch(previous._id, change)
            : writer.insert({
                  ...change,
                  categoryId: null,
                  createdBy: row.userId,
                  customColor: null,
                  deletedAt: null,
                  details: null,
                  emoji: null,
                  exchangeRate: null,
                  exchangeRateType: null,
                  icon: null,
                  imageColor: null,
                  imageKey: null,
                  income: false,
                  localId: SecureRandom.uuidV4Unsafe(),
                  onceRecurring: false,
                  recurringCoefficient: 1,
                  recurringEndDate: null,
                  recurringType: 0,
                  transferId: row.localId,
                  userId: row.userId,
              });
        seq += 1;
    }
    for (const old of existing) {
        if (![...kept.values()].includes(old)) {
            yield* writer.patch(old._id, {
                deletedAt: now,
                deviceId: MCP_DEVICE_ID,
                seq,
                updatedAt: Math.max(now, old.updatedAt + 1),
            });
            seq += 1;
        }
    }
    return seq;
});

export const updateTransfer = FunctionImpl.make(
    spec,
    "updateTransfer",
    ({ user: { userId }, transferId, expectedVersion, patch }) =>
        Effect.gen(function* run() {
            yield* requirePro(userId);
            const row = yield* (yield* DatabaseReader)
                .table(transfersTable)
                .get("by_user_and_localId", userId, transferId)
                .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
            if (!row || row.deletedAt !== null) {
                return yield* managementError("Transfer not found.");
            }
            if (row.seq !== expectedVersion) {
                return yield* managementError(
                    "Transfer changed. Read its current version with search_transfers and try again."
                );
            }
            const context = yield* contextFor(userId);
            const { now, offsetAt } = context;
            if (patch.date?.trim() === "") {
                return yield* managementError("Use YYYY-MM-DD or omit date to keep the current day.");
            }
            const dateChanged = !matchesFiledTime(row, patch, offsetAt);
            const date = dateChanged ? yield* resolveEntryInstant(patch, now, offsetAt) : row.date;
            const filed = dateChanged ? filedOn(date, offsetAt) : { day: row.day, month: row.month };
            // Native sync realigns a shared expense's loans to the parent's instant and rate.
            if (row.splitForId != null && dateChanged) {
                return yield* managementError("Change the date or time on the original shared expense.");
            }
            const note = patch.note === undefined ? row.note : (patch.note?.trim() ?? "");
            const counter = yield* seqCounter(userId);
            const writer = yield* DatabaseWriter;
            const change = {
                deviceId: MCP_DEVICE_ID,
                note,
                seq: counter.nextSeq,
                updatedAt: Math.max(now, row.updatedAt + 1),
            };
            const { from, legs, swapped, to } = yield* editedLegs(row, patch, context);
            const routeChanged = legs.fromAccountId !== row.fromAccountId || legs.toAccountId !== row.toAccountId;
            const feesChanged = patch.sourceFee !== undefined || patch.destinationFee !== undefined;
            const moneyChanged = legs.fromAmount !== row.fromAmount || legs.toAmount !== row.toAmount;
            // A note edit must never refreeze a historical rate or touch a fee's version.
            if (!dateChanged && !routeChanged && !feesChanged && !moneyChanged) {
                if (note === row.note) {
                    return yield* transferView(row, context);
                }
                yield* writer.table(transfersTable).patch(row._id, change);
                // No instants: a note moves no balance.
                yield* counter.advanceTo(counter.nextSeq + 1, []);
                return yield* transferView({ ...row, ...change }, context);
            }
            const { allocations, fees } = yield* linksFor(row);
            yield* requirePlansStayPaid(row, legs, allocations, context);
            const route = swapped ? legs : row;
            const input: TransferInput = { ...legs, date: asDate(date), note };
            const rewriteFees = routeChanged || feesChanged || dateChanged;
            if (rewriteFees) {
                input.fees = yield* editFees(fees, route, patch, input);
            }
            const frozen = yield* freezeTransfer(yield* writeRates(), input);
            const fromUsd = carriedUsd(from, legs.fromAmount, legs.fromCurrency, input.date) ?? frozen.fromAmountUsd;
            const toUsd = carriedUsd(to, legs.toAmount, legs.toCurrency, input.date) ?? frozen.toAmountUsd;
            if (fromUsd === null || toUsd === null) {
                return yield* managementError("No exchange rate is available for this transfer.");
            }
            const columns = legColumns(input, fromUsd, toUsd, { calendar: zoneCalendar(offsetAt), now: asDate(now) });
            const update = { ...columns, ...change, ...filed, date };
            const nextSeq = rewriteFees
                ? yield* writeFees(row, input, fees, route, frozen.feesUsd, filed, context, counter.nextSeq + 1)
                : counter.nextSeq + 1;
            yield* writer.table(transfersTable).patch(row._id, update);
            yield* counter.advanceTo(nextSeq);
            yield* scheduleCellRefresh(userId, counter.cells, [row.date, date, ...fees.map((fee) => fee.date)]);
            yield* scheduleBudgetAlertCheck(userId);
            return yield* transferView({ ...row, ...update }, context);
        }).pipe(handleErrors, Effect.orDie)
);
