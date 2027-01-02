import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { CATALOGS, EN } from "@/i18n/catalog";
import type { Language } from "@/i18n/languages";
import { runtimeLanguage } from "@/i18n/runtime";
import { translate } from "@/i18n/translate";

import { daysBetween } from "./local-day";

/**
 * Hook-free on purpose: widgets, Spotlight and notification bodies format dates outside React. Defaults to the
 * live language rather than English, so a call site that passes none still renders in the user's language.
 */
function dateName(key: string, language: Language, params?: Readonly<Record<string, string | number>>): string {
    return translate(key, {
        catalog: CATALOGS[language],
        fallback: EN,
        params,
    });
}

export function dayOfMonth(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    const day = zonedCalendar(zone).parts(date.getTime()).date;
    return language === "de" ? `${day}.` : String(day);
}

/** e.g. "7 Jul". Noon keeps the key's calendar day whatever the zone offset. */
export function formatDayMonth(dateKey: string, language: Language = runtimeLanguage()): string {
    const date = new Date(`${dateKey}T12:00:00`);
    return `${dayOfMonth(date, language)} ${monthAbbrevTitle(date, language)}`;
}

export function monthAbbrevTitle(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return dateName(`dates.month.${zonedCalendar(zone).parts(date.getTime()).month}`, language);
}

export function monthAbbrev(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return monthAbbrevTitle(date, language, zone).toUpperCase();
}

export function weekdayInitial(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return dateName(`dates.weekdayInitial.${zonedCalendar(zone).parts(date.getTime()).weekday}`, language);
}

/** TODAY / YESTERDAY / "FRI, 24 JUL", with "'25" appended before the current year. */
function relativeDayName(day: Date, now: Date, language: Language, zone: LedgerZone): string | null {
    const { startOfDay, addDays } = zonedCalendar(zone);
    const target = startOfDay(day).getTime();
    if (target === startOfDay(now).getTime()) {
        return dateName("common.today", language);
    }
    if (target === startOfDay(addDays(now, -1)).getTime()) {
        return dateName("common.yesterday", language);
    }
    return null;
}

export function formatDayHeader(
    day: Date,
    now: Date = new Date(),
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    return relativeDayName(day, now, language, zone)?.toUpperCase() ?? formatDateHeader(day, now, language, zone);
}

export function formatRelativeDay(
    date: Date,
    now: Date = new Date(),
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    return relativeDayName(date, now, language, zone) ?? formatChargeDate(date, now, language, zone);
}

export function formatMonthTitle(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    const { month, year } = zonedCalendar(zone).parts(date.getTime());
    return `${dateName(`dates.monthLong.${month}`, language)} ${year}`;
}

export function formatMonthHeader(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return formatMonthTitle(date, language, zone).toUpperCase();
}

/** e.g. "Yesterday" or "Thu, 29 Oct": `formatDayHeader` in sentence case. */
export function formatDayTitle(
    day: Date,
    now: Date = new Date(),
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const relative = relativeDayName(day, now, language, zone);
    if (relative) {
        return relative;
    }
    const calendar = zonedCalendar(zone);
    const { weekday: index, year } = calendar.parts(day.getTime());
    const weekday = dateName(`dates.weekday.${index}`, language);
    const base = `${weekday}, ${dayOfMonth(day, language, zone)} ${monthAbbrevTitle(day, language, zone)}`;
    return year < calendar.parts(now.getTime()).year ? `${base} '${String(year).slice(-2)}` : base;
}

export function formatDateHeader(
    day: Date,
    now: Date = new Date(),
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const calendar = zonedCalendar(zone);
    const { weekday: index, year } = calendar.parts(day.getTime());
    const weekday = dateName(`dates.weekday.${index}`, language).toUpperCase();
    const base = `${weekday}, ${dayOfMonth(day, language, zone)} ${monthAbbrev(day, language, zone)}`;
    return year < calendar.parts(now.getTime()).year ? `${base} '${String(year).slice(-2)}` : base;
}

/** e.g. "Sat, 7 Nov", with the year once it leaves the current one, as a yearly cadence does on its first step. */
export function formatChargeDate(
    date: Date,
    now: Date = new Date(),
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const calendar = zonedCalendar(zone);
    const { weekday: index, year } = calendar.parts(date.getTime());
    const weekday = dateName(`dates.weekday.${index}`, language);
    const base = `${weekday}, ${dayOfMonth(date, language, zone)} ${monthAbbrevTitle(date, language, zone)}`;
    return year === calendar.parts(now.getTime()).year ? base : `${base} ${year}`;
}

export function dueDay(date: Date, from: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE) {
    const { startOfDay } = zonedCalendar(zone);
    const days = daysBetween(startOfDay(from).getTime(), startOfDay(date).getTime());
    if (days === 0) {
        return { days, name: dateName("common.today", language) };
    }
    if (days === 1) {
        return { days, name: dateName("common.tomorrow", language) };
    }
    const name =
        days > 1 && days < 7
            ? dateName(`dates.weekdayLong.${zonedCalendar(zone).parts(date.getTime()).weekday}`, language)
            : formatChargeDate(date, from, language, zone);
    return { days, name };
}

export function paymentDay(date: Date, from: Date, language: Language, zone = DEVICE_ZONE) {
    const { days, name } = dueDay(date, from, language, zone);
    if (days === 0 || days === 1) {
        const when = dateName(days === 0 ? "today.today" : "today.tomorrow", language);
        return { days, day: when, when };
    }
    const { date: dayNumber, weekday } = zonedCalendar(zone).parts(date.getTime());
    const dated =
        language === "en"
            ? `${monthAbbrevTitle(date, language, zone)} ${dayNumber}`
            : formatSentenceDate(date, language, zone);
    const day = days < 7 ? name : dated;
    const key = weekday === 0 || weekday === 6 ? "today.onWeekend" : "today.onDay";
    return { days, day, when: dateName(days < 7 ? key : "today.onDate", language, { day }) };
}

export function formatDueDay(
    date: Date,
    from: Date,
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const { name } = dueDay(date, from, language, zone);
    return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

export function formatWeekdayDay(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return `${dateName(`dates.weekday.${zonedCalendar(zone).parts(date.getTime()).weekday}`, language)} ${dayOfMonth(date, language, zone)}`;
}

/** e.g. "Friday 25 Dec", for a screen reader: every part spoken in full where it can be. */
export function formatSpokenDay(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    const weekday = dateName(`dates.weekdayLong.${zonedCalendar(zone).parts(date.getTime()).weekday}`, language);
    return `${weekday} ${formatSentenceDate(date, language, zone)}`;
}

/** `weekday` counts from 0, Sunday. */
export function weekdayShort(weekday: number, language: Language = runtimeLanguage()): string {
    return dateName(`dates.weekday.${weekday}`, language);
}

const COLUMN_LETTERS = {
    de: 2,
    en: 3,
    es: 2,
    "es-ES": 2,
    fr: 2,
    // Two letters would make Monday and Friday the same, and Wednesday and Thursday.
    pt: 3,
    "pt-PT": 3,
} as const satisfies Record<Language, number>;

/** e.g. "Lu", over a calendar's column. The shortest name that is still one day only. */
export function weekdayColumn(weekday: number, language: Language = runtimeLanguage()): string {
    const name = weekdayShort(weekday, language).slice(0, COLUMN_LETTERS[language]);
    return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

function longDayNumber(date: Date, language: Language, zone: LedgerZone): string {
    return language === "fr" && zonedCalendar(zone).parts(date.getTime()).date === 1
        ? "1er"
        : dayOfMonth(date, language, zone);
}

/** e.g. "April 20", "20 de abril", for the middle of a sentence. */
export function formatLongDay(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return dateName("dates.longDay", language, {
        day: longDayNumber(date, language, zone),
        month: monthLongTitle(date, language, zone),
    });
}

/** e.g. "28 December to 3 January", or "1 to 31 December" when the month is the same. */
export function formatDayRange(
    from: Date,
    to: Date,
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const { parts } = zonedCalendar(zone);
    const params = {
        from: longDayNumber(from, language, zone),
        fromMonth: monthLongTitle(from, language, zone),
        to: longDayNumber(to, language, zone),
        toMonth: monthLongTitle(to, language, zone),
    };
    const sameMonth = parts(from.getTime()).month === parts(to.getTime()).month;
    return dateName(sameMonth ? "dates.range.oneMonth" : "dates.range.twoMonths", language, params);
}

export function formatUpcomingDate(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return `${dayOfMonth(date, language, zone)} ${monthAbbrev(date, language, zone)}`;
}

export function formatSentenceDate(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return `${dayOfMonth(date, language, zone)} ${monthAbbrevTitle(date, language, zone)}`;
}

/** The 24-hour form pads the hour as those locales write it; the 12-hour form must not ("09:04 PM"). */
export function formatTime(
    date: Date,
    use24Hour = false,
    language: Language = runtimeLanguage(),
    zone = DEVICE_ZONE
): string {
    const { hours, minutes } = zonedCalendar(zone).parts(date.getTime());
    const mm = String(minutes).padStart(2, "0");
    if (use24Hour) {
        return `${String(hours).padStart(2, "0")}:${mm}`;
    }
    const meridiem = dateName(hours >= 12 ? "dates.meridiem.pm" : "dates.meridiem.am", language);
    const hour12 = hours % 12 === 0 ? 12 : hours % 12;
    return `${hour12}:${mm} ${meridiem}`;
}

export function monthLongTitle(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return dateName(`dates.monthLong.${zonedCalendar(zone).parts(date.getTime()).month}`, language);
}

/** Always with the year: a target is far away, and "24 Jun" would read as this year. */
export function formatTargetMonth(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return `${monthAbbrevTitle(date, language, zone)} ${zonedCalendar(zone).parts(date.getTime()).year}`;
}

export function formatTargetDate(date: Date, language: Language = runtimeLanguage(), zone = DEVICE_ZONE): string {
    return `${dayOfMonth(date, language, zone)} ${formatTargetMonth(date, language, zone)}`;
}

export function formatTermsDate(date: Date, locale: string, zone = DEVICE_ZONE): string {
    return new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        timeZone: zone.timeZone ?? undefined,
        year: "numeric",
    }).format(date);
}
