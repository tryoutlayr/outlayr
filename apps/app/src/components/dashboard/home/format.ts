import { wallNoon } from "@outlayr/money/ledger-zone";
import { lastBy } from "@outlayr/money/memo";
import { LANGUAGES } from "@outlayr/shared/i18n";
import type { CSSProperties } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import type { LedgerCategory } from "@/lib/dashboard-series-ledger";
import { isCustomKey, isPeriodKey, priorSlice, rangeKindOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { moneyFormatter } from "@/lib/money-format";

const WEEKDAY_LEAD = /^([^\s,]+),?\s/;
const SUNDAY_NOON = Date.UTC(2023, 11, 31, 12);
const DAY_MS = 86_400_000;
const WEEK = 7;

const dateFormats = lastBy(({ date }: { date: string }) => {
    // The redesign reads "Oct 28" in English; the site's en-GB date locale would flip it.
    const dated = date === "en-GB" ? "en-US" : date;
    const short = new Intl.DateTimeFormat(dated, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
    });
    const withYear = new Intl.DateTimeFormat(dated, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        year: "numeric",
    });
    const withWeekday = new Intl.DateTimeFormat(dated, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        weekday: "short",
    });
    const withLongWeekday = new Intl.DateTimeFormat(dated, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        weekday: "long",
    });
    const month = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC" });
    const monthShort = new Intl.DateTimeFormat(date, { month: "short", timeZone: "UTC" });
    const dayNumber = new Intl.DateTimeFormat(date, { day: "numeric", timeZone: "UTC" });
    const weekdayShort = new Intl.DateTimeFormat(date, { timeZone: "UTC", weekday: "short" });
    const monthYear = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC", year: "numeric" });
    return {
        day: (day: string) => short.format(wallNoon(day)),
        dayNumber: (day: string) => dayNumber.format(wallNoon(day)),
        full: (day: string) => withYear.format(wallNoon(day)),
        month: (key: string) => month.format(wallNoon(`${key}-15`)),
        monthShort: (key: string) => monthShort.format(wallNoon(`${key}-15`)),
        monthYear: (key: string) => monthYear.format(wallNoon(`${key}-15`)),
        weekday: (day: string) => withWeekday.format(wallNoon(day)).replace(WEEKDAY_LEAD, "$1, "),
        weekdayLong: (day: string) => withLongWeekday.format(wallNoon(day)).replace(WEEKDAY_LEAD, "$1, "),
        weekdayShort: (day: string) => weekdayShort.format(wallNoon(day)),
    };
});

export function useDateFormat() {
    const { locale } = useLocale();
    return dateFormats(LANGUAGES[locale]);
}

/** `firstWeekday` is 1 for Sunday and 2 for Monday, as the ledger stores it. */
export function useWeekLetters(firstWeekday: number) {
    const { locale } = useLocale();
    const format = new Intl.DateTimeFormat(LANGUAGES[locale].date, {
        timeZone: "UTC",
        weekday: "narrow",
    });
    return Array.from({ length: WEEK }, (_, index) => format.format(SUNDAY_NOON + (firstWeekday - 1 + index) * DAY_MS));
}

export const titled = (name: string, locale: string) => `${name.charAt(0).toLocaleUpperCase(locale)}${name.slice(1)}`;

export function useCategoryName() {
    const { uncategorized } = useIntlayer("dashboard-home");
    const { locale } = useLocale();
    return (category: Pick<LedgerCategory, "id" | "name">) =>
        category.id === UNCATEGORIZED_ID ? uncategorized.value : titled(category.name, locale);
}

const YEAR_LENGTH = 4;

export function categoryTone(color: string | undefined) {
    const tone: CSSProperties & { "--pu-color"?: string } = color ? { "--pu-color": color } : {};
    return tone;
}

export function staggerStyle(index: number): CSSProperties {
    // SAFETY: --i is a custom property the row entry animation reads; CSSProperties does not list it.
    return { "--i": index } as CSSProperties;
}

export function usePeriodTitle(firstDayOfMonth: number, currentKey: string) {
    const { locale } = useLocale();
    return periodTitleFor(firstDayOfMonth, currentKey, locale);
}

export function periodTitleFor(firstDayOfMonth: number, currentKey: string, locale: keyof typeof LANGUAGES) {
    const date = dateFormats(LANGUAGES[locale]);
    return (period: Period) => {
        if (period.from.slice(0, YEAR_LENGTH) !== period.to.slice(0, YEAR_LENGTH)) {
            return `${date.full(period.from)} - ${date.full(period.to)}`;
        }
        const title =
            firstDayOfMonth === 1
                ? titled(date.month(period.key), locale)
                : `${date.day(period.from)} - ${date.day(period.to)}`;
        const year = period.key.slice(0, YEAR_LENGTH);
        return year === currentKey.slice(0, YEAR_LENGTH) ? title : `${title} ${year}`;
    };
}

export function useRangeTitle() {
    const date = useDateFormat();
    const { filters: copy } = useIntlayer("dashboard");
    return ({ from, to }: Pick<Period, "from" | "to">) => {
        if (from === to) {
            return date.day(from);
        }
        const day = from.slice(0, YEAR_LENGTH) === to.slice(0, YEAR_LENGTH) ? date.day : date.full;
        return copy.rangeLabel({ from: day(from), to: day(to) }).value;
    };
}

/** The period the page is reading, as the header and the period control both name it. */
export function usePageTitle() {
    const { filters, ledger } = useDashboard();
    const title = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey);
    const range = useRangeTitle();
    return isCustomKey(filters.range.key) ? range(filters.range) : title(filters.period);
}

/** The heading for the whole range, where `usePageTitle` names only the month a quarter or year ends on. */
export function usePeriodHeading() {
    const { filters } = useDashboard();
    const month = usePageTitle();
    const range = useRangeTitle();
    return rangeKindOf(filters.range.key) ? range(filters.range) : month;
}

export function useMonthYear() {
    const { locale } = useLocale();
    const format = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC", year: "numeric" });
    return (day: string) => format.format(wallNoon(day)).replace(".", "");
}

export function useWholeMoney(currency: string) {
    const numberLocale = useNumberLocale();
    const whole = moneyFormatter(numberLocale, {
        currency,
        maximumFractionDigits: 0,
        style: "currency",
    });
    const compact = moneyFormatter(numberLocale, {
        currency,
        maximumFractionDigits: 1,
        notation: "compact",
        style: "currency",
    });
    return { compact: (amount: number) => compact.format(amount), whole: (amount: number) => whole.format(amount) };
}

export const percentChange = (delta: number) => `${delta > 0 ? "+" : ""}${(delta * 100).toFixed(1)}%`;

export const timeOfDay = (instant: number, offset: number) => new Date(instant + offset).toISOString().slice(11, 16);

export interface PeriodName {
    long: string;
    short: string;
}

export function usePaceNames() {
    const { filters, ledger } = useDashboard();
    const { locale } = useLocale();
    const date = useDateFormat();
    const { rangeLabel } = useIntlayer("dashboard").filters;
    const prior = priorSlice(filters.range, ledger.today, ledger.firstDayOfMonth);
    const calendar = isPeriodKey(filters.range.key) && ledger.firstDayOfMonth === 1;
    const name = (period: Period): PeriodName => {
        if (calendar) {
            const month = titled(date.month(period.key), locale);
            return { long: month, short: month };
        }
        // Year-to-date and its comparison can have identical month and day labels.
        const format = filters.range.to.slice(0, 4) === prior.from.slice(0, 4) ? date.day : date.full;
        const from = format(period.from);
        const label = period.from === period.to ? from : rangeLabel({ from, to: format(period.to) }).value;
        // The chart's end labels have one short line: the day the cumulative total reached.
        return { long: label, short: date.day(period.to) };
    };
    return {
        current: name({
            ...filters.range,
            to: ledger.today < filters.range.to ? ledger.today : filters.range.to,
        }),
        previous: name(prior),
    };
}
