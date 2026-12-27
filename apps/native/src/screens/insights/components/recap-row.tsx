import { useRouter } from "expo-router";
import { use } from "react";

import { AmountsHiddenContext } from "@/components/amount-text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { useMonthRecap } from "@/data/use-month-recap";
import { monthLongTitle } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { previousMonth, recapMonthKey } from "@/domain/recap-month";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { RecapRowLayout } from "./recap-row-layout";

export function RecapRow({ nowMs, wide = false }: { nowMs: number; wide?: boolean }) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const router = useRouter();
    const colors = useColors();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const code = useGlobalCurrency(db);
    const month = previousMonth(new Date(nowMs), zone);
    const recap = useMonthRecap(db, nowMs, month);
    const hidden = use(AmountsHiddenContext);

    if (recap.entries === 0) {
        return null;
    }

    const amount = formatAmount(recap.spent, code, showCents, language) + (recap.exact || hidden ? "" : ` ${code}?`);
    const change = recap.spentChange;
    const summary =
        change === null
            ? t("insights.recap.rowSummaryFirst", { amount })
            : t("insights.recap.rowSummary", {
                  amount,
                  change: `${change > 0 ? "+" : ""}${Math.round(change * 100)}%`,
                  previous: monthLongTitle(previousMonth(month, zone), language, zone),
              });
    const title = t("insights.recap.rowTitle", { month: monthLongTitle(month, language, zone) });

    return (
        <RecapRowLayout
            amount={amount}
            change={change}
            chevronColor={colors.muted}
            hint={summary}
            label={title}
            onPress={() => router.push({ params: { month: recapMonthKey(month, zone) }, pathname: "/recap" })}
            summary={summary}
            title={title}
            wide={wide}
        />
    );
}
