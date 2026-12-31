import { Platform } from "react-native";

import { useAppSettings } from "@/contexts/display-settings-context";
import { useBankEntry } from "@/hooks/use-bank-overview";
import { useBudgetAlertsOn } from "@/lib/budget-push";
import { useCloudAccount } from "@/lib/convex";
import { phoneBlocksNotifications, useNotificationPermission } from "@/lib/notification-permission";
import { useReviewAlertsOn } from "@/lib/review-push";

const REMINDERS = ["showNotifications", "weeklyRecap", "subscriptionReminders", "installmentReminders"] as const;

/** How many switches read on in Notifications, counting only the ones that page shows. */
export function useNoticesOn(): number {
    const { state: settings } = useAppSettings();
    const bank = useBankEntry();
    const cloudAccount = useCloudAccount();
    const budgetAlerts = useBudgetAlertsOn();
    const reviewAlerts = useReviewAlertsOn();
    const permission = useNotificationPermission();
    if (phoneBlocksNotifications(permission)) {
        return 0;
    }
    const ios = Platform.OS === "ios";
    const shown = [
        ...REMINDERS.map((key) => settings.get(key)),
        ios && cloudAccount && budgetAlerts,
        ios && bank.shown && bank.accounts > 0 && reviewAlerts,
    ];
    return shown.filter(Boolean).length;
}
