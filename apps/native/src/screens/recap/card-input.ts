import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { monthLongTitle } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import type { MonthRecap } from "@/domain/month-recap";
import type { RecapCardInput } from "@/domain/recap-card";
import { previousMonth } from "@/domain/recap-month";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

const APP_URL = "TRYOUTLAYR.COM";

interface CardInputOptions {
    zone?: LedgerZone;
    code: string;
    language: Language;
    recap: MonthRecap;
    showAmounts: boolean;
    showCents: boolean;
    t: TranslateFn;
}

function headlineFor(options: CardInputOptions): string {
    const line = headlineText(options);
    return line.charAt(0).toLocaleUpperCase(options.language) + line.slice(1);
}

function headlineText({ recap, language, t, zone }: CardInputOptions): string {
    const month = monthLongTitle(recap.start, language, zone);
    const percent = recap.spentChange === null ? 0 : Math.round(Math.abs(recap.spentChange) * 100);
    if (recap.spentChange === null || percent === 0) {
        return t("insights.recap.card.first", { month });
    }
    return t(recap.spentChange > 0 ? "insights.recap.card.more" : "insights.recap.card.less", {
        month: monthLongTitle(previousMonth(recap.start, zone), language, zone),
        percent: `${percent}%`,
    });
}

export function recapCardInput(options: CardInputOptions): RecapCardInput {
    const { code, language, recap, showAmounts, showCents, t, zone = DEVICE_ZONE } = options;
    const money = (amount: number) => formatAmount(amount, code, showCents, language);
    return {
        categories: recap.topCategories.map((entry) => ({
            amount: showAmounts ? money(entry.amount) : null,
            color: entry.color,
            fraction: entry.fraction,
            name: entry.name,
            percent: `${Math.round(entry.fraction * 100)}%`,
        })),
        daysLine: t("insights.recap.card.days", { logged: recap.daysLogged, total: recap.daysInMonth }),
        headline: headlineFor(options),
        monthLabel:
            `${monthLongTitle(recap.start, language, zone)} ${zonedCalendar(zone).parts(recap.start.getTime()).year}`.toUpperCase(),
        total: showAmounts ? money(recap.spent) : null,
        url: APP_URL,
    };
}
