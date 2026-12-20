import { wall } from "@outlayr/money/ledger-zone";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";

/** The file line in the rail: its ledger-day range and row count, plus the phone summary's step. */
export function useFileMeta(rows: readonly { at: number }[], count: number, step: { n: number; total: number }) {
    const { locale } = useLocale();
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-import-review").meta;
    const tag = locale === "en" ? "en-US" : locale;
    const wallAt = (at: number) => wall(at, ledger.offsetAt(at));
    const short = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC" });
    const dayNumber = new Intl.DateTimeFormat(tag, { day: "numeric", timeZone: "UTC" });
    const full = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const rowsText = String(copy.rows({ count }));
    let meta = rowsText;
    if (rows.length > 0) {
        const first = rows.reduce((low, row) => Math.min(low, row.at), Number.POSITIVE_INFINITY);
        const last = rows.reduce((high, row) => Math.max(high, row.at), Number.NEGATIVE_INFINITY);
        const firstWall = wallAt(first);
        const lastWall = wallAt(last);
        const sameMonth =
            firstWall.getUTCFullYear() === lastWall.getUTCFullYear() &&
            firstWall.getUTCMonth() === lastWall.getUTCMonth();
        const range = String(
            copy.range({
                first: short.format(firstWall),
                last: sameMonth ? `${dayNumber.format(lastWall)}, ${lastWall.getUTCFullYear()}` : full.format(lastWall),
            })
        );
        meta = `${range} · ${rowsText}`;
    }
    return {
        meta,
        summaryMeta: String(copy.stepOf({ n: step.n, total: step.total })),
    };
}
