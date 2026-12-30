import { decimalsFor } from "@outlayr/money/currency";
import { entryRow } from "@outlayr/money/entry-row";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { zoneCalendar } from "@outlayr/money/ledger-zone";
import type { RateLookup } from "@outlayr/money/rates";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { Doc } from "../../convex/_generated/dataModel";
import type { DatabaseReader } from "../../convex/_generated/server";
import { DatabaseWriter } from "../_generated/services";
import transactionsTable from "../_generated/tables/transactions";
import { fold, InvalidAmount, MCP_DEVICE_ID, MEMORY_WINDOW } from "../mcpEntries";
import type { MerchantLook } from "./merchantRules";
import { MAX_AMOUNT } from "./sanitizeLimits";

export const entryAmount = Effect.fn("McpEntryWrite.entryAmount")(function* entryAmount(raw: number, currency: string) {
    if (!Number.isFinite(raw)) {
        return yield* new InvalidAmount({ reason: "notANumber" });
    }
    const amount = roundMoney(Math.abs(raw), decimalsFor(currency));
    if (amount === 0) {
        return yield* new InvalidAmount({ reason: "zero" });
    }
    if (amount > MAX_AMOUNT) {
        return yield* new InvalidAmount({ reason: "tooLarge" });
    }
    return amount;
});

export const loadMerchantMemory = Effect.fn("McpEntryWrite.loadMerchantMemory")(function* loadMerchantMemory(
    db: DatabaseReader,
    userId: string
) {
    // ponytail: merchant memory reads the newest 500 rows; add a by_user_and_note index if that misses old merchants.
    return yield* Effect.promise(() =>
        db
            .query("transactions")
            .withIndex("by_user_and_seq", (q) => q.eq("userId", userId))
            .order("desc")
            .take(MEMORY_WINDOW)
    );
});

export const newestMatchingCategory = (
    recent: readonly Doc<"transactions">[],
    note: string,
    income: boolean,
    live: ReadonlySet<string>
) => {
    if (note === "") {
        return null;
    }
    const wanted = fold(note);
    let best: Doc<"transactions"> | null = null;
    for (const row of recent) {
        if (
            row.deletedAt !== null ||
            row.income !== income ||
            row.categoryId === null ||
            !live.has(row.categoryId) ||
            fold(row.note) !== wanted
        ) {
            continue;
        }
        if (best === null || row.date > best.date) {
            best = row;
        }
    }
    return best?.categoryId ?? null;
};

export interface EntryWriteInput {
    userId: string;
    localId: string;
    seq: number;
    now: number;
    offsetAt: OffsetAt;
    look: MerchantLook;
    lookup: RateLookup;
    accountId: string | null;
    amount: number;
    categoryId: string | null;
    categoryName: string | null;
    currency: string;
    date: number;
    details: string | null;
    income: boolean;
    /** The installment this entry is a fee on. */
    installmentId?: string;
    note: string;
    onceRecurring?: boolean;
    recurringCoefficient?: number;
    recurringEndDate?: number | null;
    recurringType?: number;
}

export const insertEntryRow = Effect.fn("McpEntryWrite.insertEntryRow")(function* insertEntryRow(
    input: EntryWriteInput
) {
    const row = yield* entryRow(
        input.lookup,
        input.localId,
        {
            accountId: input.accountId,
            amount: input.amount,
            categoryId: input.categoryId,
            currency: input.currency,
            date: DateTime.toDate(DateTime.makeUnsafe(input.date)),
            details: input.details,
            income: input.income,
            note: input.note,
            onceRecurring: input.onceRecurring ?? false,
            recurringCoefficient: input.recurringCoefficient ?? 1,
            recurringEndDate:
                input.recurringEndDate == null ? null : DateTime.toDate(DateTime.makeUnsafe(input.recurringEndDate)),
            recurringType: input.recurringType ?? RECURRING_TYPE.none,
        },
        {
            calendar: zoneCalendar(input.offsetAt),
            categoryName: input.categoryName,
            currency: input.currency,
            now: DateTime.toDate(DateTime.makeUnsafe(input.now)),
        }
    );
    yield* (yield* DatabaseWriter).table(transactionsTable).insert({
        ...input.look,
        accountId: row.accountId,
        amount: row.amount,
        amountUsd: row.amountUsd,
        categoryId: row.categoryId,
        createdBy: input.userId,
        currency: row.currency,
        date: input.date,
        day: row.day.getTime(),
        deletedAt: null,
        details: row.details,
        deviceId: MCP_DEVICE_ID,
        exchangeRate: row.exchangeRate,
        exchangeRateType: row.exchangeRateType,
        feeForId: null,
        feeRate: null,
        income: row.income,
        installmentId: input.installmentId ?? null,
        localId: input.localId,
        month: row.month.getTime(),
        note: row.note,
        onceRecurring: row.onceRecurring,
        paidVia: null,
        receipt: null,
        occurrencePeriod: null,
        recurringAnchorDay: row.recurringAnchorDay,
        recurringCoefficient: row.recurringCoefficient,
        recurringEndDate: row.recurringEndDate === null ? null : row.recurringEndDate.getTime(),
        recurringType: row.recurringType,
        seq: input.seq,
        transferId: null,
        uncleared: false,
        unreviewed: false,
        updatedAt: input.now,
        userId: input.userId,
    });
    return row;
});
