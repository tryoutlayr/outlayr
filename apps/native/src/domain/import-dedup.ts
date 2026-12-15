import { merchantKey } from "@outlayr/money/merchant-key";
import { zonedCalendar, DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { ImportEntry } from "@/data/transfer-core";

export interface ExistingRow {
    amount: number;
    date: Date;
    income: boolean;
    note: string;
}

export function dedupFingerprint(row: ExistingRow, zone: LedgerZone = DEVICE_ZONE): string {
    return `${zonedCalendar(zone).startOfDay(row.date).getTime()}|${row.amount.toFixed(3)}|${row.income ? 1 : 0}|${merchantKey(row.note)}`;
}

export function fingerprintsOf(rows: readonly ExistingRow[], zone: LedgerZone = DEVICE_ZONE): ReadonlySet<string> {
    return new Set(rows.map((row) => dedupFingerprint(row, zone)));
}

export function flagDuplicates(
    entries: readonly ImportEntry[],
    existing: ReadonlySet<string>,
    zone: LedgerZone = DEVICE_ZONE
): ReadonlySet<number> {
    const flagged = new Set<number>();
    for (const entry of entries) {
        if (existing.has(dedupFingerprint(entry, zone))) {
            flagged.add(entry.row);
        }
    }
    return flagged;
}
