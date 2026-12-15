import { offsetTransitions } from "@outlayr/money/ledger-zone";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { min, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { outsideMoves, outsidePayments, transactions, transfers } from "@/db/schema";

import type { SpendDb } from "./budget-spent";

type CellTable = typeof transactions | typeof transfers | typeof outsidePayments | typeof outsideMoves;

// Every account read must split the same UTC rate day into the same plot days.
// Each cell rounds independently, so different groupings can disagree by a cent.
export function zoneDayKeySql(column: SQLWrapper, zone: LedgerZone, range: { start: number; end: number }) {
    if (zone.timeZone === null) {
        return sql<string>`strftime('%Y-%m-%d', ${column} / 1000, 'unixepoch', 'localtime')`;
    }
    const transitions = offsetTransitions(zone.offsetAt, range.start, range.end);
    const branches = transitions.map(({ at, before }) => sql`WHEN ${column} < ${at} THEN ${before}`);
    const last = zone.offsetAt(range.end);
    const offset = branches.length ? sql`CASE ${sql.join(branches, sql` `)} ELSE ${last} END` : sql`${last}`;
    return sql<string>`strftime('%Y-%m-%d', (${column} + ${offset}) / 1000.0, 'unixepoch')`;
}

// Settled cells only read through now. Skip the extra minimum query entirely on the device path.
export function plotDaySql(db: SpendDb, table: CellTable, zone: LedgerZone, now: Date) {
    const first =
        zone.timeZone === null
            ? null
            : db
                  .select({ date: min(table.date) })
                  .from(table)
                  .get()?.date;
    return zoneDayKeySql(table.date, zone, { start: first?.getTime() ?? now.getTime(), end: now.getTime() });
}
