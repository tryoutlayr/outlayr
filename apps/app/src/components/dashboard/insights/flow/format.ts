import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useLocale } from "react-intlayer";

const strip = (value: string) => value.replace(".", "");

/** Short dates in the ledger's language, with a compact dash range for one month. */
export function useFlowDates() {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const dated = date === "en-GB" ? "en-US" : date;
    const monthDay = new Intl.DateTimeFormat(dated, { day: "numeric", month: "short", timeZone: "UTC" });
    const dayOnly = new Intl.DateTimeFormat(dated, { day: "numeric", timeZone: "UTC" });
    const short = (day: string) => strip(monthDay.format(wallNoon(day)));
    return {
        range: (from: string, to: string) => {
            if (from === to) {
                return short(from);
            }
            const first = short(from);
            const second = from.slice(0, 7) === to.slice(0, 7) ? dayOnly.format(wallNoon(to)) : short(to);
            return `${first}–${second}`;
        },
        short,
    };
}
