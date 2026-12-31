import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { AuthenticationType, supportedAuthenticationTypesAsync } from "expo-local-authentication";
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

const FACE_ID = "Face ID";

const biometricNameAtom = Atom.make(
    Effect.tryPromise(() => supportedAuthenticationTypesAsync()).pipe(
        Effect.map((types) => (types.includes(AuthenticationType.FINGERPRINT) ? "Touch ID" : FACE_ID)),
        Effect.orElseSucceed(() => FACE_ID)
    )
).pipe(Atom.withLabel("app-lock:biometric-name"));

/** Apple's name for what this device reads. Null on Android, where it is "fingerprint" in the user's language. */
export function useBiometricName(): string | null {
    const name = AsyncResult.getOrElse(useAtomValue(biometricNameAtom), () => FACE_ID);
    return Platform.OS === "android" ? null : name;
}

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
