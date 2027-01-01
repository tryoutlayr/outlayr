import type { CurrencyBucket } from "@outlayr/money/currency-totals";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { translateNow } from "@/i18n/runtime";

import { formatDayHeader, formatTime } from "./dates";
import type { DayCardInput } from "./day-card";
import { entryTitle } from "./entry-title";
import { localDayKey } from "./local-day";
import { amountDigits, amountParts, withCurrencySymbol } from "./money";

interface CardableTransaction {
    amount: number;
    categoryName: string | null;
    currency: string | null;
    date: Date;
    details?: string | null;
    fees?: readonly CardableTransaction[];
    id: string;
    income: boolean;
    note: string;
    transferId: string | null;
}

export interface CardableSection {
    data: readonly CardableTransaction[];
    day: Date;
    totals: readonly CurrencyBucket[];
}

export interface DayCardOptions {
    zone?: LedgerZone;
    currency: string;
    showCents: boolean;
    swapTimeLabel: boolean;
    use24Hour: boolean;
}

function figure(amount: number, code: string, showCents: boolean): string {
    const parts = amountParts(amount, code, showCents);
    return withCurrencySymbol(parts, amountDigits(parts));
}

function signed(amount: number, code: string, showCents: boolean): string {
    return `${amount < 0 ? "-" : "+"}${figure(amount, code, showCents)}`;
}

/** Honours the Log's display settings: someone who turned cents off must not get them back in a shared card. */
export function dayCardContent(
    section: CardableSection,
    options: DayCardOptions,
    now: Date = new Date()
): DayCardInput {
    return {
        dayLabel: formatDayHeader(section.day, now, undefined, options.zone),
        rows: section.data
            .flatMap((row) => [row, ...(row.fees ?? [])])
            .map((row) => {
                const code = row.currency ?? options.currency;
                const magnitude = figure(row.amount, code, options.showCents);
                const label = options.swapTimeLabel
                    ? row.categoryName
                    : formatTime(row.date, options.use24Hour, undefined, options.zone);
                const transferNote = row.transferId === row.id ? row.details : null;
                return {
                    amount: `${row.income ? "+" : "-"}${magnitude}`,
                    meta: [label, transferNote].filter(Boolean).join(" · "),
                    note: entryTitle(row, translateNow),
                };
            }),
        // Side by side, never summed, matching the day header's refusal to invent a rate.
        total: section.totals
            .map((bucket) => signed(bucket.amount, bucket.currencyCode, options.showCents))
            .join(" / "),
    };
}

export function dayCardFileName(day: Date, zone?: LedgerZone): string {
    return `outlayr-${localDayKey(day.getTime(), zone)}.png`;
}
