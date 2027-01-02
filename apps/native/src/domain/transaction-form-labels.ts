import type { UsdPeggedCode } from "@outlayr/money/currency";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";

import { formatSentenceDate } from "@/domain/dates";
import { sameTimeOnDay } from "@/domain/local-day";
import { formatAmount, formatFixed, minorUnitsFor } from "@/domain/money";
import { leadLabelKey } from "@/domain/subscription-reminder";
import type { LeadLabelKey } from "@/domain/subscription-reminder";
import type { TransferRateChoice } from "@/domain/transfer-rate-options";
import type { TranslationKey } from "@/i18n/catalog";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

// `recurringType` is a plain column, not a checked union, so an unknown one falls through to the caller's default.
const CADENCE_LABEL_KEY = new Map<number, TranslationKey>([
    [RECURRING_TYPE.daily, "transaction.cadence.daily"],
    [RECURRING_TYPE.weekly, "transaction.cadence.weekly"],
    [RECURRING_TYPE.monthly, "transaction.cadence.monthly"],
    [RECURRING_TYPE.yearly, "transaction.cadence.yearly"],
]);

export function cadenceLabel(t: TranslateFn, type: number): string {
    return t(CADENCE_LABEL_KEY.get(type) ?? "transaction.cadence.monthly");
}

const BCV_CURRENCY = "VES";

export function quotedByBcv(...currencies: readonly string[]): boolean {
    return currencies.includes(BCV_CURRENCY);
}

const RATE_NAME_KEYS = {
    binance: "transaction.rate.binance",
    custom: "transaction.rate.custom",
    eur_reference: "transaction.rate.eur_reference",
    official: "transaction.rate.official",
} as const satisfies Record<TransferRateChoice, TranslationKey>;

const RATE_SOURCE_WORD_KEYS = {
    binance: "transaction.rate.binance",
    custom: "transaction.sentence.rateSource.custom",
    eur_reference: "transaction.sentence.rateSource.eur_reference",
    official: "transaction.sentence.rateSource.official",
} as const satisfies Record<TransferRateChoice, TranslationKey>;

export function rateNameKey(
    type: TransferRateChoice,
    bcv: boolean,
    pegged: UsdPeggedCode | null = null
): TranslationKey {
    if (type === "binance") {
        return pegged === "USDC" ? "transaction.rate.binanceUsdc" : "transaction.rate.binance";
    }
    return bcv && type === "official" ? "transaction.rate.officialBcv" : RATE_NAME_KEYS[type];
}

export function rateSourceWordKey(
    type: TransferRateChoice,
    bcv: boolean,
    pegged: UsdPeggedCode | null = null
): TranslationKey {
    if (type === "binance") {
        return pegged === "USDC" ? "transaction.rate.binanceUsdc" : "transaction.rate.binance";
    }
    return bcv && type === "official" ? "transaction.sentence.rateSource.officialBcv" : RATE_SOURCE_WORD_KEYS[type];
}

const RATE_DELTA_SAME = 0.05;

interface RateDelta {
    bcv: boolean;
    code: string;
    difference: number;
    language: Language;
    percent: number;
}

export function rateDeltaLine(t: TranslateFn, { bcv, code, difference, language, percent }: RateDelta): string {
    const source = t(rateSourceWordKey("official", bcv));
    const line =
        Math.abs(percent) >= RATE_DELTA_SAME
            ? t(percent > 0 ? "transaction.rate.deltaAbove" : "transaction.rate.deltaBelow", {
                  percent: `${formatFixed(Math.abs(percent), 1, language)}%`,
                  source,
              })
            : t("transaction.rate.deltaSame", { source });
    if (Math.abs(difference) < 10 ** -minorUnitsFor(code) / 2) {
        return line;
    }
    const amount = formatAmount(Math.abs(difference), code, true, language);
    return `${line} · ${t(difference > 0 ? "transaction.rate.deltaMore" : "transaction.rate.deltaLess", { amount, source })}`;
}

const NAMED_LIMIT = 28;

export function namedWithCount(names: readonly string[]): string {
    let shown = 1;
    while (shown < names.length && names.slice(0, shown + 1).join(", ").length <= NAMED_LIMIT) {
        shown += 1;
    }
    const stated = names.slice(0, shown).join(", ");
    return shown === names.length ? stated : `${stated} +${names.length - shown}`;
}

export function ctaKey(mode: "create" | "edit", isSubscription: boolean): TranslationKey {
    if (mode === "edit") {
        return "transaction.cta.save";
    }
    return isSubscription ? "transaction.cta.addSubscription" : "transaction.cta.add";
}

const LEAD_LABEL_KEY = {
    "settings.notifications.leadDaysBefore": "transaction.remind.daysBefore",
    "settings.notifications.leadOff": "transaction.remind.off",
    "settings.notifications.leadOneDay": "transaction.remind.dayBefore",
    "settings.notifications.leadOneWeek": "transaction.remind.weekBefore",
    "settings.notifications.leadSameDay": "transaction.remind.sameDay",
    "settings.notifications.leadThreeDays": "transaction.remind.daysBefore",
    "settings.notifications.leadTwoDays": "transaction.remind.daysBefore",
} satisfies Record<LeadLabelKey, TranslationKey>;

export function leadLabel(t: TranslateFn, lead: number | null): string {
    // A null lead resolves to `remind.off`, which carries no `{count}`.
    return t(LEAD_LABEL_KEY[leadLabelKey(lead)], { count: lead ?? undefined });
}

// After a skipped midnight, shifting today's 01:00 would miss yesterday's midnight.
export function whenDay(now: Date, back: number, zone: LedgerZone): Date {
    const calendar = zonedCalendar(zone);
    return zone.timeZone === null
        ? calendar.addDays(calendar.startOfDay(now), -back)
        : new Date(calendar.addLocalDays(now.getTime(), -back));
}

/** The ledger's yesterday, at the time it is there now, or its last moment if the clock skipped that time. */
export function sameTimeYesterday(now: Date, zone: LedgerZone): Date {
    const today = zonedCalendar(zone).startOfDay(now).getTime();
    return new Date(Math.min(sameTimeOnDay(whenDay(now, 1, zone), now, zone).getTime(), today - 1));
}

interface WhenOptions {
    zone?: LedgerZone;
    date: Date;
    interval: string | null;
    language?: Language;
    now: Date;
}

export function whenIsToday({ date, interval, now, zone = DEVICE_ZONE }: Omit<WhenOptions, "language">): boolean {
    const { startOfDay } = zonedCalendar(zone);
    return interval === null && startOfDay(date).getTime() === startOfDay(now).getTime();
}

export function transactionWhenLabel(
    t: TranslateFn,
    { date, interval, language, now, zone = DEVICE_ZONE }: WhenOptions
): string {
    if (interval !== null) {
        return t("transaction.sentence.when.repeating", { date: formatSentenceDate(date, language, zone), interval });
    }
    if (whenIsToday({ date, interval, now, zone })) {
        return t("transaction.sentence.when.today");
    }
    const target = zonedCalendar(zone).startOfDay(date).getTime();
    if (target === whenDay(now, 1, zone).getTime()) {
        return t("transaction.sentence.when.yesterday");
    }
    return t("transaction.sentence.when.on", { date: formatSentenceDate(date, language, zone) });
}
