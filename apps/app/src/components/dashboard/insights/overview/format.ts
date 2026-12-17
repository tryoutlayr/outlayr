import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useLocale } from "react-intlayer";

import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";

import { useInsightsFormat } from "../format";

const SUNDAY_NOON = Date.UTC(2023, 11, 31, 12);
const DAY_MS = 86_400_000;
const WEEK = 7;

const noonOf = (value: string) => wallNoon(value.length === 7 ? `${value}-15` : value);

export function useDaybookFormat() {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const dated = date === "en-GB" ? "en-US" : date;
    const longDay = new Intl.DateTimeFormat(dated, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        weekday: "long",
    });
    const monthLong = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC" });
    const monthShort = new Intl.DateTimeFormat(dated, { month: "short", timeZone: "UTC" });
    const monthYear = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC", year: "numeric" });
    const weekdayLong = new Intl.DateTimeFormat(date, { timeZone: "UTC", weekday: "long" });
    const weekdayShort = new Intl.DateTimeFormat(date, { timeZone: "UTC", weekday: "short" });
    const weekdayNarrow = new Intl.DateTimeFormat(date, { timeZone: "UTC", weekday: "narrow" });
    return {
        longDay: (day: string) => longDay.format(noonOf(day)).replace(".", ""),
        monthLong: (value: string) => monthLong.format(noonOf(value)),
        monthShort: (key: string) => monthShort.format(noonOf(key)).replace(".", ""),
        monthYear: (value: string) => monthYear.format(noonOf(value)),
        weekdayLong: (day: string) => weekdayLong.format(noonOf(day)),
        weekdayShort: (day: string) => weekdayShort.format(noonOf(day)).replace(".", ""),
        weekLetters: (firstWeekday: number, narrow: boolean) => {
            const format = narrow ? weekdayNarrow : weekdayShort;
            return Array.from({ length: WEEK }, (_, index) =>
                format.format(SUNDAY_NOON + (firstWeekday - 1 + index) * DAY_MS).replace(".", "")
            );
        },
    };
}

export function useShortAmount() {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    return (value: number) => (Math.abs(value) >= 10_000 ? fmt.compact(value) : fmt.whole(value));
}

export function useCategoryLabel() {
    const { ledger } = useDashboard();
    const categoryName = useCategoryName();
    return (categoryId: string | null) => {
        if (categoryId === null) {
            return "";
        }
        const top = ledger.categories.get(categoryId);
        if (top) {
            return categoryName(top);
        }
        const row = ledger.books.categories.find((each) => each.localId === categoryId && each.deletedAt === null);
        return row ? categoryName({ id: row.localId, name: row.name ?? "" }) : "";
    };
}
