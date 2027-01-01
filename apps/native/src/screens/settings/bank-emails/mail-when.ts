import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import { formatChargeDate, formatRelativeDay, formatTime } from "@/domain/dates";
import { daysBetween, startOfLocalDay } from "@/domain/local-day";
import { useLanguage } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

const DAYS_WITHOUT_YEAR = 300;

/** The time today, then "Yesterday", then "Tue, 29 Dec". */
export function mailWhen(at: number, nowMs: number, use24Hour: boolean, language: Language): string {
    const date = new Date(at);
    const days = daysBetween(startOfLocalDay(at), startOfLocalDay(nowMs));
    if (days === 0) {
        return formatTime(date, use24Hour, language);
    }
    // Measured from itself a date never shows its year, which in January would sit on every email of December.
    return days > 1 && days < DAYS_WITHOUT_YEAR
        ? formatChargeDate(date, date, language)
        : formatRelativeDay(date, new Date(nowMs), language);
}

export function useMailWhen(): (at: number) => string {
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const now = useNow();
    return (at) => mailWhen(at, now, use24Hour, language);
}
