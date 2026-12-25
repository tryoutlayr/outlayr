import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useLocale } from "react-intlayer";

/** Short dates in the ledger's language, with a compact dash range for one month. */
export function useFlowDates(short: (day: string) => string) {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const dated = date === "en-GB" ? "en-US" : date;
    const dayOnly = new Intl.DateTimeFormat(dated, { day: "numeric", timeZone: "UTC" });
    return {
        range: (from: string, to: string) => {
            if (from === to) {
                return short(from);
            }
            const first = short(from);
            const second = from.slice(0, 7) === to.slice(0, 7) ? dayOnly.format(wallNoon(to)) : short(to);
            return `${first}–${second}`;
        },
    };
}
