import { NativeTabs } from "expo-router/native-tabs";

import { DockedAddButton } from "@/components/floating-add-button";
import { useDatabase } from "@/contexts/local-data-context";
import { useOverBudgetCount } from "@/data/budgets";
import { useReviewCount } from "@/data/review-queue";
import { useNow } from "@/data/use-now";
import { useHeldBankEmails } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";
import { tabListeners } from "@/navigation/analytics";
import { GlassTabBar } from "@/navigation/glass-tab-bar";
import { useGlassTabBar } from "@/navigation/tab-bar";
import { useTabChromeHidden } from "@/navigation/tab-chrome";
import { useResumedImport } from "@/screens/import/use-resumed-import";
import { useColors } from "@/theme/use-colors";
import { TourProvider } from "@/tour/tour-provider";

const LABEL_STYLE = {
    default: { fontWeight: "400" },
    selected: { fontWeight: "600" },
} as const;

export default function TabLayout() {
    useResumedImport();
    const { tint } = useColors();
    const t = useTranslation();
    const db = useDatabase();
    const nowMs = useNow();
    const overBudget = useOverBudgetCount(db, nowMs);
    const toReview = useReviewCount(db) + useHeldBankEmails().length;
    const glass = useGlassTabBar();
    const chromeHidden = useTabChromeHidden();

    return (
        <TourProvider>
            <NativeTabs
                hidden={glass || chromeHidden}
                labelStyle={LABEL_STYLE}
                screenListeners={tabListeners}
                tintColor={tint}
            >
                <NativeTabs.Trigger name="(transactions)">
                    <NativeTabs.Trigger.Icon xcasset={{ default: "nano.log", selected: "nano.log-selected" }} />
                    <NativeTabs.Trigger.Label>{t("nav.tab.log")}</NativeTabs.Trigger.Label>
                    {toReview > 0 ? <NativeTabs.Trigger.Badge>{String(toReview)}</NativeTabs.Trigger.Badge> : null}
                </NativeTabs.Trigger>
                <NativeTabs.Trigger name="insights">
                    <NativeTabs.Trigger.Icon
                        xcasset={{ default: "nano.insights", selected: "nano.insights-selected" }}
                    />
                    <NativeTabs.Trigger.Label>{t("nav.tab.insights")}</NativeTabs.Trigger.Label>
                </NativeTabs.Trigger>
                <NativeTabs.Trigger name="balances">
                    <NativeTabs.Trigger.Icon xcasset={{ default: "nano.budgets", selected: "nano.budgets-selected" }} />
                    <NativeTabs.Trigger.Label>{t("nav.tab.balances")}</NativeTabs.Trigger.Label>

                    {overBudget > 0 ? <NativeTabs.Trigger.Badge>{String(overBudget)}</NativeTabs.Trigger.Badge> : null}
                </NativeTabs.Trigger>
                <NativeTabs.Trigger name="(runway)">
                    <NativeTabs.Trigger.Icon xcasset={{ default: "nano.explore", selected: "nano.explore-selected" }} />
                    <NativeTabs.Trigger.Label>{t("nav.tab.runway")}</NativeTabs.Trigger.Label>
                </NativeTabs.Trigger>
            </NativeTabs>
            {glass && !chromeHidden ? (
                <>
                    <DockedAddButton />
                    <GlassTabBar badges={{ "(transactions)": toReview, balances: overBudget }} />
                </>
            ) : null}
        </TourProvider>
    );
}
