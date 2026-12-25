import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";

import type { Database } from "@/db/client";
import { transactions, transfers } from "@/db/schema";

import { useLedgerZone } from "./ledger-zone";
import { useLiveQuery } from "./live-query";
import { useDecoratedRows } from "./transactions";
import type { TransactionWithCategory } from "./transactions";
import { LOG_COLUMNS } from "./transactions-core";

export function usePaidCharges(db: Database, nowMs: number): TransactionWithCategory[] {
    const now = new Date(nowMs);
    const zone = useLedgerZone(db);
    const monthStart = zonedCalendar(zone).firstOfMonth(now);
    const charge = and(
        isNull(transactions.deletedAt),
        eq(transactions.onceRecurring, true),
        eq(transactions.income, false),
        isNull(transactions.transferId),
        isNull(transactions.installmentId),
        gte(transactions.date, monthStart),
        lte(transactions.date, now)
    );
    const rows = useLiveQuery(
        [transactions, transfers],
        () => {
            // A card fee is its own row and never recurs, so it comes along with the charge it is for.
            const charges = db.select({ id: transactions.id }).from(transactions).where(charge);
            return db
                .select(LOG_COLUMNS)
                .from(transactions)
                .where(or(charge, and(isNull(transactions.deletedAt), inArray(transactions.feeForId, charges))))
                .orderBy(desc(transactions.day), desc(transactions.date));
        },
        [nowMs, zone.timeZone],
        nowMs
    );
    return useDecoratedRows(db, rows);
}
