import { useFocusEffect } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";

import { useAppSettings } from "@/contexts/display-settings-context";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { budgetAlertsOn } from "@/lib/budget-push";
import { useCloudAccount } from "@/lib/convex";
import { reviewAlertsOn } from "@/lib/review-push";

const REMINDERS = ["showNotifications", "weeklyRecap", "subscriptionReminders", "installmentReminders"] as const;

const readPushAlerts = () => ({ budget: budgetAlertsOn(), review: reviewAlertsOn() });

/** How many switches are on in Notifications, counting only the ones that page shows. */
export function useNoticesOn(): number {
    const { state: settings } = useAppSettings();
    const bank = useBankEntry();
    const cloudAccount = useCloudAccount();
    // This install's own switches notify nobody, so they are read again on the way back from their page.
    const [push, setPush] = useState(readPushAlerts);
    useFocusEffect(() => {
        const next = readPushAlerts();
        if (next.budget !== push.budget || next.review !== push.review) {
            setPush(next);
        }
    });
    const ios = Platform.OS === "ios";
    const shown = [
        ...REMINDERS.map((key) => settings.get(key)),
        ios && cloudAccount && push.budget,
        ios && bank.shown && bank.accounts > 0 && push.review,
    ];
    return shown.filter(Boolean).length;
}
