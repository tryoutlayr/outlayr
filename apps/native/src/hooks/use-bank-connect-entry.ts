import { useIsFocused } from "expo-router";

import { useRevenueCat } from "@/contexts/revenuecat-context";
import { bankLinkRegion } from "@/domain/linked-banks";
import { useRegionCode } from "@/hooks/use-region-code";
import { useWhen } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";

type BankConnectSurface = "accounts_empty" | "onboarding" | "settings_banks" | "settings_integrations";

/** Counts a visible offer to connect a bank once per focus, and returns the tap report for the same offer. */
export function useBankConnectEntry(surface: BankConnectSurface, shown: boolean) {
    const region = useRegionCode();
    const isPro = useRevenueCat().kind === "pro";
    const properties = {
        country_code: region?.toUpperCase() ?? null,
        eligible_for_banking: bankLinkRegion(region),
        is_pro: isPro,
        surface,
    };
    // Tabs mount before they are opened, so an offer counts only while its screen is focused.
    useWhen(useIsFocused() && shown, () => {
        posthog?.capture("bank_connect_entry_viewed", properties);
        return undefined;
    });
    return (opensPaywall: boolean) => {
        posthog?.capture("bank_connect_clicked", { ...properties, opens_paywall: opensPaywall });
    };
}
