import { ordinalDay } from "@/data/settings-core";
import { LAST_DAY } from "@/domain/payday";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

const WEEKDAY_KEYS = [
    "dates.weekdayLong.0",
    "dates.weekdayLong.1",
    "dates.weekdayLong.2",
    "dates.weekdayLong.3",
    "dates.weekdayLong.4",
    "dates.weekdayLong.5",
    "dates.weekdayLong.6",
] as const;

export function dayWord(day: number, language: Language, t: TranslateFn): string {
    return day === LAST_DAY ? t("payday.day.last") : t("payday.day", { day: ordinalDay(day, language) });
}

export function weekdayWord(weekday: number, t: TranslateFn): string {
    return t(WEEKDAY_KEYS[weekday] ?? WEEKDAY_KEYS[5]);
}
