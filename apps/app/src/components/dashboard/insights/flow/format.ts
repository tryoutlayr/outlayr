import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useLocale } from "react-intlayer";

import type { Ledger } from "@/lib/dashboard-series-ledger";

import { useInsightsFormat } from "../format";

const masked = () => "••••";

export function useFlowFormat(ledger: Ledger) {
    const fmt = useInsightsFormat(ledger);
    return ledger.books.appMeta.some(({ key, value }) => key === "hideAmounts" && value === "true")
        ? {
              ...fmt,
              amount: masked,
              entry: masked,
              entrySigned: masked,
              signed: masked,
              whole: masked,
              signedWhole: masked,
          }
        : fmt;
}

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
