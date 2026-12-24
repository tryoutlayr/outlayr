import { Platform } from "react-native";

import type { Database } from "@/db/client";
import type { OriSettings } from "@/domain/ori-setup";
import { budgetAlertsOn } from "@/lib/budget-push";
import { isCloudAccount } from "@/lib/convex";
import { themePreferenceForValue } from "@/theme/theme-preference";

import { Meta } from "./app-meta-core";

const switched = (on: boolean) => (on ? "on" : "off");

export const readOriSettings = (db: Database): OriSettings => ({
    budgetAlerts: Platform.OS === "ios" && isCloudAccount() ? switched(budgetAlertsOn()) : null,
    currency: Meta.getSync(db, "currency"),
    hideAmounts: switched(Meta.getSync(db, "hideAmounts")),
    reminders: switched(Meta.getSync(db, "showNotifications")),
    theme: themePreferenceForValue(Meta.getSync(db, "colorScheme")),
});
