import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useIntlayer, useLocale } from "react-intlayer";

import { shownOf } from "@/lib/dashboard-series-ledger";
import type { Ledger, PrintedRow } from "@/lib/dashboard-series-ledger";
import { periodKindOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { money as moneyIn } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { moneyFormatter } from "@/lib/money-format";
import { wholePercentFormat } from "@/lib/percent-format";

const spanKind = (span: Period) => periodKindOf(span.key) ?? "month";

export function useInsightsFormat({ currency, firstDayOfMonth }: Pick<Ledger, "currency" | "firstDayOfMonth">) {
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const { money } = useDisplayFormat();
    const { date } = LANGUAGES[locale];
    const { range } = useIntlayer("dashboard-insights-bar");
    // The web frames read "Oct 28"; the site's en-GB date locale would flip it.
    const dated = date === "en-GB" ? "en-US" : date;
    const dayOfMonth = new Intl.DateTimeFormat(dated, { day: "numeric", timeZone: "UTC" });
    const monthDay = new Intl.DateTimeFormat(dated, { day: "numeric", month: "short", timeZone: "UTC" });
    const share = wholePercentFormat(numberLocale);
    const shortMonth = new Intl.DateTimeFormat(dated, { month: "short", timeZone: "UTC" });
    const longMonth = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC" });
    const longMonthYear = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC", year: "numeric" });
    const compact = moneyFormatter(numberLocale, {
        currency,
        maximumFractionDigits: 1,
        notation: "compact",
        style: "currency",
    });
    const shortDate = (value: string) => monthDay.format(wallNoon(value)).replace(".", "");
    const between = (from: string, to: string) =>
        range({
            from: shortDate(from),
            to: from.slice(0, 7) === to.slice(0, 7) ? dayOfMonth.format(wallNoon(to)) : shortDate(to),
        }).value;
    const entry = (row: PrintedRow, sign: 1 | -1, display: "always" | "auto") => {
        const shown = shownOf({ currency }, row);
        return money(sign * shown.amount, shown.currency, display);
    };
    return {
        amount: (value: number) => money(value, currency),
        compact: (value: number) => compact.format(value).replace(/K$/, "k"),
        date: shortDate,
        longMonth: (value: string) => longMonth.format(wallNoon(value)),
        /** One entry's amount, in its own currency when no rate converts it. */
        entry: (row: PrintedRow) => entry(row, 1, "auto"),
        entrySigned: (row: PrintedRow, sign: 1 | -1) => entry(row, sign, "always"),
        /** A ratio as a whole percent: "37%". */
        share,
        signed: (value: number) => money(value, currency, "always"),
        spanName: (span: Period) => {
            const kind = spanKind(span);
            if (kind === "year") {
                return span.key;
            }
            return kind === "month" && firstDayOfMonth === 1
                ? longMonthYear.format(wallNoon(span.from))
                : between(span.from, span.to);
        },
        /** The span without its year: "October", "Oct 25 to 31" or "2026". */
        spanShort: (span: Period) => {
            const kind = spanKind(span);
            if (kind === "year") {
                return span.key;
            }
            return kind === "month" && firstDayOfMonth === 1
                ? longMonth.format(wallNoon(span.from))
                : between(span.from, span.to);
        },
        /** The span as an axis label: "Oct", "Oct 25" or "2026". */
        spanTick: (span: Period) => {
            const kind = spanKind(span);
            if (kind === "year") {
                return span.key;
            }
            return kind === "month" && firstDayOfMonth === 1
                ? shortMonth.format(wallNoon(span.from)).replace(".", "")
                : shortDate(span.from);
        },
        whole: (value: number) => moneyIn(value, currency, "auto", false, numberLocale),
        signedWhole: (value: number) => moneyIn(value, currency, "always", false, numberLocale),
        month: (key: string) => shortMonth.format(wallNoon(`${key}-15`)),
    };
}
