import { useRouter } from "expo-router";
import { View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { FreePlanSection } from "@/components/settings/free-plan-section";
import { ProPlanSection } from "@/components/settings/pro-plan-section";
import { SettingsCard } from "@/components/settings/settings-card";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { paywallHref } from "@/domain/paywall-trigger";
import { useTranslation } from "@/i18n/context";

/** The plan's place on the account page, signed in or out. */
export function AccountPlan() {
    const pages = useRouter();
    const t = useTranslation();
    const isPro = useRevenueCat().kind === "pro";
    return (
        <>
            <SettingsCard>
                <LinkRow
                    icon="CreditCard"
                    onPress={() => pages.push(paywallHref("settings"))}
                    title={t("settings.panel.plan")}
                    value={t(isPro ? "pro.col.pro" : "pro.col.free")}
                />
            </SettingsCard>
            <View className="px-1">
                <FreePlanSection />
                <ProPlanSection />
            </View>
        </>
    );
}
