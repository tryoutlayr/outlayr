import { useState } from "react";
import { Platform } from "react-native";

import type { SettingsIconName } from "@/components/settings/settings-icons";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { translateNow } from "@/i18n/runtime";
import { notifyFailure } from "@/lib/notify";
import { toggleAppLockCommand } from "@/state/settings-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

export const BIOMETRIC_ICON: SettingsIconName = Platform.OS === "android" ? "FingerprintPattern" : "ScanFace";

/** The app lock as a switch: it reads as switched while the phone is still asking for the face or finger. */
export function useBiometricLock() {
    const db = useDatabase();
    const saved = useAppSettings().state.get("biometricLock");
    const [pending, setPending] = useState<boolean | null>(null);
    const toggleAppLock = useAtomAction(toggleAppLockCommand, {
        onSettled: () => setPending(null),
        onSuccess: (messageKey) => {
            if (messageKey) {
                notifyFailure({
                    body: translateNow(messageKey),
                    title: translateNow("settings.lock.alertTitle"),
                });
            }
        },
    });
    return {
        on: pending ?? saved,
        setOn: (next: boolean) => {
            setPending(next);
            toggleAppLock({
                db,
                next,
                promptMessage: translateNow(next ? "settings.lock.promptOn" : "settings.lock.promptOff"),
            });
        },
    };
}
