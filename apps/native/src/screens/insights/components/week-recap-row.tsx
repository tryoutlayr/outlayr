import { useRouter } from "expo-router";
import { use } from "react";

import { AmountsHiddenContext } from "@/components/amount-text";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { useWeekRecap } from "@/data/use-week-recap";
import { formatSentenceDate } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { previousWeek, recapWeekKey } from "@/domain/recap-week";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { RecapRowLayout } from "./recap-row-layout";

export function WeekRecapRow({ nowMs, wide = false }: { nowMs: number; wide?: boolean }) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const router = useRouter();
    const colors = useColors();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const code = useGlobalCurrency(db);
    const firstWeekday = useSetting("firstWeekday");
    const week = previousWeek(new Date(nowMs), firstWeekday, zone);
    const recap = useWeekRecap(db, nowMs, week);
    const hidden = use(AmountsHiddenContext);

    if (recap.entries === 0) {
        return null;
    }

    const amount = formatAmount(recap.spent, code, showCents, language) + (recap.exact || hidden ? "" : ` ${code}?`);
    const change = recap.spentChange;
    const summary =
        change === null
            ? t("insights.recap.rowSummaryFirst", { amount })
            : t("insights.weekRecap.rowSummary", {
                  amount,
                  change: `${change > 0 ? "+" : ""}${Math.round(change * 100)}%`,
              });
    const title = t("insights.weekRecap.eyebrow", { date: formatSentenceDate(week, language, zone) });

    return (
        <RecapRowLayout
            amount={amount}
            change={change}
            chevronColor={colors.muted}
            hint={summary}
            label={title}
            onPress={() => router.push({ params: { week: recapWeekKey(week, zone) }, pathname: "/recap/week" })}
            summary={summary}
            title={title}
            wide={wide}
        />
    );
}
