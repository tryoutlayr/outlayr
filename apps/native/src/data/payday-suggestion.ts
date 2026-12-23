import { addDays, startOfDay } from "@outlayr/money/calendar";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { and, eq, gt, gte, isNull, lte, or } from "drizzle-orm";

import type { Database } from "@/db/client";
import { categories, transactions } from "@/db/schema";
import { detectPaydays, PAYDAY_HISTORY_DAYS } from "@/domain/payday-detect";
import type { DetectedPayday } from "@/domain/payday-detect";
import type { Runway } from "@/domain/runway";

import { useMeta } from "./app-meta";
import { kept } from "./deletion-plan";
import { useLedgerZone } from "./ledger-zone";
import { NO_READ, useLiveQuery } from "./live-query";
import { usePendingDeletes } from "./use-deferred-delete";

const DETECTOR_COLUMNS = {
    accountId: transactions.accountId,
    amount: transactions.amount,
    categoryId: categories.id,
    categoryPreset: categories.preset,
    currency: transactions.currency,
    date: transactions.date,
    feeForId: transactions.feeForId,
    note: transactions.note,
    onceRecurring: transactions.onceRecurring,
    recurringType: transactions.recurringType,
    transferId: transactions.transferId,
} as const;

/** The payday logged income points to, while Runway has none and the person has not said their pay varies. */
export function usePaydaySuggestion(
    db: Database,
    nowMs: number,
    { accounts, paydays }: Pick<Runway, "accounts" | "paydays">
): DetectedPayday | null {
    const zone = useLedgerZone(db);
    const payVaries = useMeta(db, "payVaries");
    const dismissed = useMeta(db, "dismissedPaydays");
    const pending = usePendingDeletes();
    const asking = paydays.length === 0 && !payVaries;
    const entries = useLiveQuery(
        [transactions, categories],
        () => {
            if (!asking) {
                return NO_READ;
            }
            const now = new Date(nowMs);
            return db
                .select(DETECTOR_COLUMNS)
                .from(transactions)
                .leftJoin(categories, and(eq(transactions.categoryId, categories.id), isNull(categories.deletedAt)))
                .where(
                    and(
                        isNull(transactions.deletedAt),
                        eq(transactions.income, true),
                        // Income already on a schedule marks its name as tracked, however far ahead it is.
                        or(
                            and(
                                gte(transactions.date, addDays(startOfDay(now), -PAYDAY_HISTORY_DAYS)),
                                lte(transactions.date, now)
                            ),
                            gt(transactions.recurringType, RECURRING_TYPE.none)
                        ),
                        kept("transactions", pending)
                    )
                );
        },
        [asking, nowMs, pending],
        nowMs
    );
    // Pay into an account Runway leaves out would save, and Runway would still ask for a payday.
    const included = new Set(accounts.filter((account) => account.included).map(({ id }) => id));
    const counted = entries.filter(({ accountId }) => accountId === null || included.has(accountId));
    const skipped = new Set(dismissed);
    return detectPaydays(counted, new Date(nowMs), zone).find(({ key }) => !skipped.has(key)) ?? null;
}
