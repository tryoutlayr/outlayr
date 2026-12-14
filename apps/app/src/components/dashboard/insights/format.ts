import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useIntlayer, useLocale } from "react-intlayer";

import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodKindOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { money as moneyIn } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { moneyFormatter } from "@/lib/money-format";
import { wholePercentFormat } from "@/lib/percent-format";

const spanKind = (span: Period) => periodKindOf(span.key) ?? "month";

/** A ratio as a signed percent to one decimal, in the reader's number locale: "+1,166.7%". */
export const signedPercentFormat = (numberLocale: string) =>
    new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1, signDisplay: "exceptZero", style: "percent" });

export function useInsightsFormat({
    currency,
    firstDayOfMonth,
    today,
}: Pick<Ledger, "currency" | "firstDayOfMonth" | "today">) {
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const { money } = useDisplayFormat();
    const { date } = LANGUAGES[locale];
    const { range } = useIntlayer("dashboard-insights-bar");
    // The web frames read "Oct 28"; the site's en-GB date locale would flip it.
    const dated = date === "en-GB" ? "en-US" : date;
    const dayOfMonth = new Intl.DateTimeFormat(dated, { day: "numeric", timeZone: "UTC" });
    const monthDay = new Intl.DateTimeFormat(dated, { day: "numeric", month: "short", timeZone: "UTC" });
    const plain = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1, notation: "compact" });
    const signedPercent = signedPercentFormat(numberLocale);
    const magnitude = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1, style: "unit", unit: "percent" });
    const tenthPercent = new Intl.NumberFormat(numberLocale, {
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
        signDisplay: "exceptZero",
        style: "unit",
        unit: "percent",
    });
    const share = wholePercentFormat(numberLocale);
    const dayFormat = new Intl.DateTimeFormat(date, { day: "numeric", month: "short", timeZone: "UTC" });
    const shortMonth = new Intl.DateTimeFormat(dated, { month: "short", timeZone: "UTC" });
    const longMonth = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC" });
    const longMonthYear = new Intl.DateTimeFormat(date, { month: "long", timeZone: "UTC", year: "numeric" });
    const compact = moneyFormatter(numberLocale, {
        currency,
        maximumFractionDigits: 1,
        notation: "compact",
        style: "currency",
    });
    const day = (value: string) => dayFormat.format(wallNoon(value));
    const shortDate = (value: string) => monthDay.format(wallNoon(value)).replace(".", "");
    const between = (from: string, to: string) =>
        range({
            from: shortDate(from),
            to: from.slice(0, 7) === to.slice(0, 7) ? dayOfMonth.format(wallNoon(to)) : shortDate(to),
        }).value;
    return {
        amount: (value: number) => money(value, currency),
        axis: (value: number) => plain.format(value).toLowerCase(),
        compact: (value: number) => compact.format(value).replace(/K$/, "k"),
        date: shortDate,
        day,
        longMonth: (value: string) => longMonth.format(wallNoon(value)),
        /** A ratio as a signed percent, to one decimal: "+1,166.7%". */
        percent: (ratio: number) => signedPercent.format(ratio),
        /** An unsigned ratio as a percent to one decimal for copy that writes its own sign: "1,166.7%". */
        magnitude: (ratio: number) => magnitude.format(Math.abs(ratio) * 100),
        /** A ratio as a whole percent: "37%". */
        share,
        /** A ratio as a signed whole percent: "+12%", "0%". */
        signedShare: wholePercentFormat(numberLocale, "exceptZero"),
        /** A ratio as a signed percent to exactly one decimal, or "0%" when that rounds away: "+4.0%". */
        signedTenths: (ratio: number) => {
            const tenth = Math.round(ratio * 100 * 10) / 10;
            return tenth === 0 ? share(0) : tenthPercent.format(tenth);
        },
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
        periodName: (period: Period) => {
            if (firstDayOfMonth !== 1) {
                return `${day(period.from)} - ${day(period.to)}`;
            }
            const sameYear = period.from.slice(0, 4) === today.slice(0, 4);
            return (sameYear ? longMonth : longMonthYear).format(wallNoon(period.from));
        },
    };
}
