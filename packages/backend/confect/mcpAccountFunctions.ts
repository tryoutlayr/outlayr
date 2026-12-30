import { toAccountKind } from "@outlayr/money/account-kind";
import { frozenUsd } from "@outlayr/money/canonical-usd";
import { movedDue, statementCycle } from "@outlayr/money/card-statement";
import { decimalsFor, isPickableCurrency } from "@outlayr/money/currency";
import { isoDay, zoneCalendar } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";
import { freezeTransfer, legColumns } from "@outlayr/money/transfer-row";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Record from "effect/Record";

import type { AccountsDoc, TransfersDoc } from "./_generated/docs";
import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import transfersTable from "./_generated/tables/transfers";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import {
    createId,
    handleErrors,
    managementError,
    requirePro,
    validateArtwork,
    verifiedImageKey,
    writeRates,
} from "./lib/mcpManagement";
import { filedDay, isoTimestamp, matchesFiledTime, resolveEntryInstant } from "./lib/mcpTimestamp";
import { MAX_AMOUNT } from "./lib/sanitizeLimits";
import { seqCounter } from "./lib/syncGuards";
import { dayInstant, fold, keyedLocalId, MCP_DEVICE_ID } from "./mcpEntries";
import { accountSettings, ledgerClock, zoneOffset } from "./mcpLedger.impl";
import type { AccountOptions } from "./mcpManagement";
import spec from "./mcpManagement.spec";

const MAX_NAME_LENGTH = 120;

export const accountRows = Effect.fn("McpAccounts.rows")(function* accountRows(userId: string) {
    const reader = yield* DatabaseReader;
    return yield* reader
        .table(accountsTable)
        .index("by_user_and_seq", (q) => q.eq("userId", userId))
        .collect();
});

const liveAccounts = (rows: readonly AccountsDoc[]) => rows.filter((row) => row.deletedAt === null);

const accountView = (row: AccountsDoc) => ({
    ...accountSettings(row),
    archived: (row.archivedAt ?? null) !== null,
    currency: row.currency,
    id: row.localId,
    initialBalance: row.initialBalance,
    kind: toAccountKind(row.kind),
    name: row.name,
    version: row.seq,
});

const createdAccountView = (row: AccountsDoc) => {
    const { archived: _archived, ...account } = accountView(row);
    return account;
};

function nameProblem(rows: readonly AccountsDoc[], id: string | null, name: string) {
    if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
        return `Account names must have 1 to ${MAX_NAME_LENGTH} characters.`;
    }
    if (rows.some((row) => row.localId !== id && row.name !== null && fold(row.name) === fold(name))) {
        return "An account with that name already exists.";
    }
    return null;
}

export const positiveAmount = Effect.fn("McpAccounts.positiveAmount")(function* positiveAmount(
    amount: number,
    currency: string,
    label: string
) {
    if (!Number.isFinite(amount)) {
        return yield* managementError(`Use a finite ${label}.`);
    }
    const rounded = roundMoney(amount, decimalsFor(currency));
    if (rounded <= 0) {
        return yield* managementError(`The ${label} must be positive.`);
    }
    if (rounded > MAX_AMOUNT) {
        return yield* managementError(`The ${label} is too large.`);
    }
    return rounded;
});

const resolveSettings = Effect.fn("McpAccounts.resolveSettings")(function* resolveSettings(
    userId: string,
    options: AccountOptions,
    kind: string,
    currency: string,
    row?: AccountsDoc
) {
    const saved = {
        creditLimit: row?.creditLimit ?? null,
        paymentDay: row?.paymentDay ?? null,
        statementDay: row?.statementDay ?? null,
    };
    const {
        artwork,
        creditLimit = saved.creditLimit,
        paymentDay = saved.paymentDay,
        statementDay = saved.statementDay,
    } = options;
    const isLimitChanged = creditLimit !== saved.creditLimit;
    const isCycleChanged = paymentDay !== saved.paymentDay || statementDay !== saved.statementDay;
    // A loan keeps its due day in `paymentDay`, so clearing is refused there too.
    if ((isLimitChanged || isCycleChanged) && (kind !== "liability" || row?.loanTermMonths != null)) {
        return yield* managementError("Only a card can have a credit limit or billing cycle.");
    }
    if (
        isCycleChanged &&
        ((statementDay === null) !== (paymentDay === null) ||
            [statementDay, paymentDay].some((day) => day !== null && (!Number.isInteger(day) || day < 1 || day > 31)))
    ) {
        return yield* managementError("Set statementDay and paymentDay to days 1 through 31, or clear both.");
    }
    const card = {
        creditLimit:
            isLimitChanged && creditLimit !== null
                ? yield* positiveAmount(creditLimit, currency, "credit limit")
                : creditLimit,
        paymentDay,
        statementDay,
    };
    if (artwork === undefined && row) {
        const { customColor, emoji, icon, imageColor, imageKey } = row;
        return { ...card, customColor, emoji, icon, imageColor, imageKey };
    }
    const { color = null, emoji = null, icon = null, imageKey = null, website } = artwork ?? {};
    const error = validateArtwork({ color, emoji, icon });
    if (error) {
        return yield* error;
    }
    if ([emoji, icon, imageKey, website].filter((value) => value != null).length > 1) {
        return yield* managementError("Choose only one of emoji, icon, imageKey or website.");
    }
    const key =
        imageKey === null && website === undefined
            ? null
            : yield* verifiedImageKey(userId, imageKey ?? undefined, website);
    return { ...card, customColor: color, emoji, icon, imageColor: null, imageKey: key };
});

/** The stored form of the day the bank set for the card's last statement. Null goes back to its payment day. */
const resolveStatementDue = Effect.fn("McpAccounts.resolveStatementDue")(function* resolveStatementDue(
    row: AccountsDoc,
    { paymentDay, statementDay }: { paymentDay: number | null; statementDay: number | null },
    dueDate: string | null
) {
    if (dueDate === null) {
        return null;
    }
    if (toAccountKind(row.kind) !== "liability" || row.loanTermMonths != null) {
        return yield* managementError("Only a card can have a statementDueDate.");
    }
    if (statementDay === null || paymentDay === null) {
        return yield* managementError("Set the card's statementDay and paymentDay before statementDueDate.");
    }
    const { now, offsetAt } = yield* ledgerClock(row.userId);
    const { closedOn, latestDueOn, scheduledDueOn } = statementCycle(
        statementDay,
        paymentDay,
        isoDay(now, offsetAt(now)),
        row.statementDue ?? null
    );
    const dueOn = dueDate.trim();
    yield* dayInstant(dueOn, offsetAt);
    if (dueOn <= closedOn || dueOn > latestDueOn) {
        return yield* managementError(
            `Use a statementDueDate (YYYY-MM-DD) after ${closedOn}, when the last statement closed, and no later than ${latestDueOn}.`
        );
    }
    return dueOn === scheduledDueOn ? null : movedDue(closedOn, dueOn);
});

function sameSettings(
    row: AccountsDoc,
    settings: Effect.Success<ReturnType<typeof resolveSettings>> & { statementDue: string | null }
) {
    return Record.keys(settings).every((key) => (row[key] ?? null) === settings[key]);
}

const transferView = (row: TransfersDoc, offsetAt: OffsetAt) => ({
    amount: row.fromAmount,
    currency: row.fromCurrency,
    date: filedDay(row, offsetAt),
    timestamp: isoTimestamp(row.date),
    id: row.localId,
    note: row.note,
    toAmount: row.toAmount,
    toCurrency: row.toCurrency,
    version: row.seq,
});

function transferMatches(
    row: TransfersDoc,
    values: {
        fromAccountId: string;
        fromAmount: number;
        fromCurrency: string;
        toAccountId: string;
        toAmount: number;
        toCurrency: string;
    }
) {
    return (
        row.fromAccountId === values.fromAccountId &&
        row.toAccountId === values.toAccountId &&
        row.fromAmount === values.fromAmount &&
        row.toAmount === values.toAmount &&
        row.fromCurrency === values.fromCurrency &&
        row.toCurrency === values.toCurrency
    );
}

export const createAccount = FunctionImpl.make(spec, "createAccount", (args) =>
    Effect.gen(function* run() {
        const {
            user: { userId },
        } = args;
        yield* requirePro(userId);
        const name = args.name.trim();
        const { kind } = args;
        const currency = args.currency.trim().toUpperCase();
        if (!isPickableCurrency(currency)) {
            return yield* managementError("Use an ISO 4217 currency code such as USD, or USDT or USDC.");
        }
        if (!Number.isFinite(args.initialBalance ?? 0)) {
            return yield* managementError("Use a finite opening balance.");
        }
        const initialBalance = roundMoney(args.initialBalance ?? 0, decimalsFor(currency));
        if (Math.abs(initialBalance) > MAX_AMOUNT) {
            return yield* managementError("The opening balance is too large.");
        }
        const localId = args.idempotencyKey
            ? yield* keyedLocalId(userId, args.idempotencyKey)
            : SecureRandom.uuidV4Unsafe();
        const rows = yield* accountRows(userId);
        const existing = rows.find((row) => row.localId === localId);
        // Account IDs predate namespaced request fingerprints. Keep their original derivation for retries.
        if (args.idempotencyKey) {
            const { color, emoji, icon, imageKey, website } = args.artwork ?? {};
            const matchesUntracked =
                existing &&
                existing.name === name &&
                toAccountKind(existing.kind) === kind &&
                existing.currency === currency &&
                existing.initialBalance === initialBalance;
            const card = [args.creditLimit ?? null, args.statementDay ?? null, args.paymentDay ?? null];
            const look = [color ?? null, emoji ?? null, icon ?? null, imageKey ?? null, website ?? null];
            const input = [name, kind, currency, initialBalance, ...card, ...look];
            yield* createId(userId, "account", args.idempotencyKey, input, matchesUntracked);
        }
        if (existing) {
            if (existing.deletedAt !== null) {
                return yield* managementError("This account was deleted.");
            }
            return createdAccountView(existing);
        }
        if (args.artwork?.website !== undefined && !args.logoVerified) {
            return yield* managementError("Outlayr could not find a logo for that website.");
        }
        const settings = yield* resolveSettings(userId, args, kind, currency);
        const live = liveAccounts(rows);
        const problem = nameProblem(live, null, name);
        if (problem !== null) {
            return yield* managementError(problem);
        }
        const now = yield* Clock.currentTimeMillis;
        const lookup = yield* writeRates();
        const opening = yield* frozenUsd(lookup, initialBalance, currency, DateTime.toDate(DateTime.makeUnsafe(now)));
        const counter = yield* seqCounter(userId);
        const writer = yield* DatabaseWriter;
        yield* writer.table(accountsTable).insert({
            ...settings,
            archivedAt: null,
            checkedAt: null,
            currency,
            dateCreated: now,
            deletedAt: null,
            deviceId: MCP_DEVICE_ID,
            initialBalance,
            initialBalanceDate: now,
            initialBalanceUsd: opening.amountUsd,
            kind,
            localId,
            name,
            seq: counter.nextSeq,
            sortOrder: live.reduce((next, row) => Math.max(next, row.sortOrder + 1), 0),
            updatedAt: now,
            userId,
        });
        yield* counter.advanceTo(counter.nextSeq + 1);
        return {
            ...accountSettings(settings),
            currency,
            id: localId,
            initialBalance,
            kind,
            name,
            version: counter.nextSeq,
        };
    }).pipe(handleErrors, Effect.orDie)
);

export const updateAccount = FunctionImpl.make(spec, "updateAccount", (args) =>
    Effect.gen(function* run() {
        const {
            accountId,
            archived,
            expectedVersion,
            name: requestedName,
            statementDueDate,
            user: { userId },
        } = args;
        yield* requirePro(userId);
        const live = liveAccounts(yield* accountRows(userId));
        const row = live.find((item) => item.localId === accountId);
        if (!row) {
            return yield* managementError("Account not found.");
        }
        if (toAccountKind(row.kind) === "person") {
            return yield* managementError("Person accounts cannot be changed here.");
        }
        if (row.seq !== expectedVersion) {
            return yield* managementError("Account changed. Read its current version and try again.");
        }
        const base = yield* resolveSettings(userId, args, toAccountKind(row.kind), row.currency, row);
        const statementDue =
            statementDueDate === undefined
                ? (row.statementDue ?? null)
                : yield* resolveStatementDue(row, base, statementDueDate);
        const settings = { ...base, statementDue };
        const name = requestedName === undefined ? row.name : requestedName.trim();
        const isArchived = archived === undefined ? (row.archivedAt ?? null) !== null : archived;
        if (sameSettings(row, settings) && name === row.name && isArchived === ((row.archivedAt ?? null) !== null)) {
            return accountView(row);
        }
        if (name !== row.name) {
            const problem = nameProblem(live, accountId, name);
            if (problem !== null) {
                return yield* managementError(problem);
            }
        }
        const now = yield* Clock.currentTimeMillis;
        const counter = yield* seqCounter(userId);
        const writer = yield* DatabaseWriter;
        const change = {
            ...settings,
            archivedAt: isArchived ? (row.archivedAt ?? now) : null,
            deviceId: MCP_DEVICE_ID,
            name,
            seq: counter.nextSeq,
            updatedAt: Math.max(now, row.updatedAt + 1),
        };
        yield* writer.table(accountsTable).patch(row._id, change);
        yield* counter.advanceTo(counter.nextSeq + 1);
        return accountView({ ...row, ...change });
    }).pipe(handleErrors, Effect.orDie)
);

export const logTransfer = FunctionImpl.make(spec, "logTransfer", (args) =>
    Effect.gen(function* run() {
        const {
            user: { userId },
        } = args;
        yield* requirePro(userId);
        const rows = yield* accountRows(userId);
        const live = liveAccounts(rows);
        const from = live.find((row) => row.localId === args.fromAccountId);
        const to = live.find((row) => row.localId === args.toAccountId);
        if (!from) {
            return yield* managementError("From account not found.");
        }
        if (!to) {
            return yield* managementError("To account not found.");
        }
        if ((from.archivedAt ?? null) !== null) {
            return yield* managementError(`${from.name} is archived. Unarchive it before transferring.`);
        }
        if ((to.archivedAt ?? null) !== null) {
            return yield* managementError(`${to.name} is archived. Unarchive it before transferring.`);
        }
        if (from.localId === to.localId) {
            return yield* managementError("Choose two different accounts for a transfer.");
        }
        const fromCurrency = from.currency;
        const toCurrency = to.currency;
        const crossed = fromCurrency !== toCurrency;
        const amount = yield* positiveAmount(args.amount, fromCurrency, "amount");
        let toAmount = amount;
        if (crossed) {
            if (args.toAmount === undefined) {
                return yield* managementError(
                    `toAmount is required because ${from.name} uses ${fromCurrency} and ${to.name} uses ${toCurrency}.`
                );
            }
            toAmount = yield* positiveAmount(args.toAmount, toCurrency, "toAmount");
        } else if (args.toAmount !== undefined && roundMoney(args.toAmount, decimalsFor(toCurrency)) !== amount) {
            return yield* managementError("Omit toAmount when both accounts use the same currency.");
        }
        const now = yield* Clock.currentTimeMillis;
        const offsetAt = yield* zoneOffset(userId, now);
        const note = args.note?.trim() ?? "";
        const localId = args.idempotencyKey
            ? yield* keyedLocalId(userId, args.idempotencyKey)
            : SecureRandom.uuidV4Unsafe();
        const logged = yield* (yield* DatabaseReader)
            .table(transfersTable)
            .get("by_user_and_localId", userId, localId)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
        const values = {
            fromAccountId: args.fromAccountId,
            fromAmount: amount,
            fromCurrency,
            toAccountId: args.toAccountId,
            toAmount,
            toCurrency,
        };
        if (logged) {
            if (logged.deletedAt !== null) {
                return yield* managementError("The transfer saved with this idempotency key was deleted.");
            }
            if (
                !transferMatches(logged, values) ||
                (args.timestamp !== undefined && !matchesFiledTime(logged, args, offsetAt))
            ) {
                return yield* managementError("This idempotencyKey was already used for a different transfer.");
            }
            return { ...transferView(logged, offsetAt), from: from.name, to: to.name };
        }
        const date = yield* resolveEntryInstant(args, now, offsetAt);
        const lookup = yield* writeRates();
        const input = {
            date: DateTime.toDate(DateTime.makeUnsafe(date)),
            exchangeRate: crossed ? toAmount / amount : 1,
            exchangeRateType: crossed ? "custom" : null,
            fees: {},
            fromAccountId: from.localId,
            fromAmount: amount,
            fromCurrency,
            note,
            toAccountId: to.localId,
            toAmount,
            toCurrency,
        };
        const { fromAmountUsd, toAmountUsd } = yield* freezeTransfer(lookup, input);
        const legs = legColumns(input, fromAmountUsd, toAmountUsd, {
            calendar: zoneCalendar(offsetAt),
            now: DateTime.toDate(DateTime.makeUnsafe(now)),
        });
        const counter = yield* seqCounter(userId);
        const writer = yield* DatabaseWriter;
        yield* writer.table(transfersTable).insert({
            ...legs,
            createdBy: userId,
            date,
            dateCreated: now,
            day: legs.day.getTime(),
            deletedAt: null,
            deviceId: MCP_DEVICE_ID,
            localId,
            month: legs.month.getTime(),
            seq: counter.nextSeq,
            updatedAt: now,
            userId,
        });
        yield* counter.advanceTo(counter.nextSeq + 1);
        yield* scheduleCellRefresh(userId, counter.cells, [date]);
        yield* scheduleBudgetAlertCheck(userId);
        return {
            amount,
            currency: fromCurrency,
            date: isoDay(date, offsetAt(date)),
            timestamp: isoTimestamp(date),
            from: from.name,
            id: localId,
            note,
            to: to.name,
            toAmount,
            toCurrency,
            version: counter.nextSeq,
        };
    }).pipe(handleErrors, Effect.orDie)
);
