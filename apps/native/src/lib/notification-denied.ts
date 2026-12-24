import { Alert } from "react-native";

import { translateNow } from "@/i18n/runtime";

import { openNotificationSettings } from "./reminders";

export function showDeniedAlert(): void {
    Alert.alert(translateNow("settings.notifications.deniedTitle"), translateNow("settings.notifications.deniedBody"), [
        {
            style: "cancel",
            text: translateNow("settings.notifications.notNow"),
        },
        {
            onPress: openNotificationSettings,
            text: translateNow("settings.notifications.openSettings"),
        },
    ]);
}
