import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { formatUpcomingDate } from "@/domain/dates";
import { amountParts } from "@/domain/money";
import { translateNow } from "@/i18n/runtime";
import { publishWatchSnapshot } from "@/lib/watch-link";
import type { WatchSnapshot } from "@/lib/watch-link";

import type { WidgetProps } from "./props";

export const APPLIED_WINDOW_MS = 86_400_000;

export function publishWatch(props: WidgetProps, now: Date, zone: LedgerZone, applied: WatchSnapshot["applied"]) {
    const budget = props.Budget.views.auto;
    const money = amountParts(0, props.currency);
    publishWatchSnapshot({
        applied,
        budget: {
            elapsedFraction: budget.elapsedFraction,
            endsAt: budget.endsAt,
            isOverall: budget.isOverall,
            name: budget.name,
            over: budget.over,
            percent: budget.percent,
            periodLabel: budget.periodLabel,
            present: budget.present,
            remaining: budget.remaining,
            remainingCaption: budget.remainingCaption,
            spentFraction: budget.spentFraction ?? 0,
        },
        categories: props.categories,
        currency: props.currency,
        dateLabel: formatUpcomingDate(now, undefined, zone).toUpperCase(),
        entries: props.watchEntries,
        money: {
            cents: props.showCents,
            decimal: money.locale.decimal,
            group: money.locale.group,
            minorUnits: money.minorUnits,
            symbol: money.symbol,
        },
        labels: {
            all: translateNow("watch.all"),
            average: translateNow("watch.average"),
            empty: translateNow("watch.empty"),
            income: translateNow("common.income"),
            recent: translateNow("watch.recent"),
            spent: translateNow("watch.spent"),
            week: translateNow("watch.week"),
            yesterday: translateNow("common.yesterday").toUpperCase(),
        },
        publishedAt: now.getTime(),
        timeZone: zone.timeZone,
        todayLabel: props.Log.todayLabel,
        todaySpent: props.Log.todaySpent,
        week: props.week,
        zeroSpent: props.zeroSpent,
    });
}
