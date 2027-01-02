import { useAtomValue } from "@effect/atom-react/Hooks";
import SquareLock02Icon from "@hugeicons-pro/core-solid-rounded/SquareLock02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { createContext, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useSetting } from "@/contexts/display-settings-context";
import { lockFailureMessage, lockGate, lockIsUnenforceable } from "@/domain/app-lock";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { lockEnforceableAtom } from "@/lib/app-lock-enforceable";
import { useLayoutMirror, useMirror, useOnUnmount } from "@/lib/lifecycle";
import { currentLeave, PrivacyLock, privacyCover, useLeave } from "@/lib/privacy-cover";
import { SILENT } from "@/state/atom-command";
import { requestUnlockCommand } from "@/state/cloud-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { ScreenFadeLock } from "@/theme/screen-fade";
import { useColors } from "@/theme/use-colors";
import { useIsDark } from "@/theme/use-is-dark";

const LockOpenContext = createContext(true);

export function useAppLockOpen(): boolean {
    return useContext(LockOpenContext);
}

// Holds the shield over `children` rather than unmounting them, which would discard the navigation stack.
export function AppLockGate({ children }: { children: ReactNode }) {
    const t = useTranslation();
    const enabled = useSetting("biometricLock");
    const leave = useLeave();
    const [openFor, setOpenFor] = useState<number | null>(null);
    const [unenforceable, setUnenforceable] = useState(false);
    const [failure, setFailure] = useState<TranslationKey | null>(null);
    const [checking, setChecking] = useState(false);

    // Seeded from the mount-time setting, so a launch with the lock on is not mistaken for turning it on.
    const [armed, setArmed] = useState(enabled);
    if (enabled !== armed) {
        setArmed(enabled);
        // The Settings toggle only flips on behind a passed check, so prompting here would be a second prompt.
        setOpenFor(leave);
        if (!enabled) {
            setUnenforceable(false);
            setFailure(null);
        }
    }

    const probe = useAtomValue(lockEnforceableAtom(enabled));
    const probed = AsyncResult.isSuccess(probe) ? probe.value : null;
    const enforceable = unenforceable ? false : probed;

    const unlock = useAtomAction(
        requestUnlockCommand,
        {
            onSettled: () => setChecking(false),
            onSuccess: (result) => {
                // The phone answered for an earlier time: nothing it says opens the page now.
                if (result.leave !== currentLeave()) {
                    return;
                }
                if (result.success) {
                    setFailure(null);
                    setOpenFor(result.leave);
                    return;
                }
                if (lockIsUnenforceable(result.error)) {
                    setUnenforceable(true);
                    return;
                }
                setFailure(lockFailureMessage(result.error));
            },
        },
        SILENT
    );
    const attempt = () => {
        setChecking(true);
        unlock(t("transaction.lock.prompt"));
    };

    const gate = lockGate(enabled, openFor === leave, enforceable);
    useCover(enabled && enforceable !== false, gate === "open" ? leave : null);

    // One automatic prompt per shut gate: re-prompting would reopen a sheet the user just dismissed.
    const prompted = useRef(false);
    useMirror([gate, enforceable], () => {
        if (gate === "open") {
            prompted.current = false;
            return;
        }
        if (enforceable !== true || prompted.current) {
            return;
        }
        prompted.current = true;
        attempt();
    });

    return (
        <View className="flex-1">
            <LockOpenContext.Provider value={gate === "open"}>{children}</LockOpenContext.Provider>
            {gate === "shut" ? (
                <AppLockScreen busy={checking} message={failure ? t(failure) : null} onUnlock={attempt} />
            ) : null}
        </View>
    );
}

/** In the commit that shows or hides the lock: native code hears of it before that commit reaches the screen. */
function useCover(armed: boolean, openFor: number | null): void {
    const { background, subtle: icon } = useColors();
    const dark = useIsDark();

    useLayoutMirror([armed, background, dark, icon, openFor], () => {
        privacyCover.update({ armed, background, dark, icon, openFor });
    });
    // Whatever replaces the gate shows no ledger, and may be an error screen with the only way out.
    useOnUnmount(() => privacyCover.update({ armed: false, background, dark, icon, openFor: null }));
}

function AppLockScreen({ busy, message, onUnlock }: { busy: boolean; message: string | null; onUnlock: () => void }) {
    const colors = useColors();
    const t = useTranslation();

    return (
        <PrivacyLock style={StyleSheet.absoluteFill}>
            <View className="bg-background absolute inset-0">
                {ScreenFadeLock ? <ScreenFadeLock style={StyleSheet.absoluteFill} /> : null}
                {/* From the middle up by a fixed amount, where the native cover has the same icon. */}
                <View className="absolute inset-x-0 top-1/2 -mt-20 items-center gap-4 px-8">
                    <HugeiconsIcon color={colors.subtle} icon={SquareLock02Icon} size={56} />
                    <Text className="font-sans-semibold text-foreground text-title">{t("transaction.lock.title")}</Text>

                    <Pressable
                        accessibilityRole="button"
                        className="bg-accent rounded-xl px-6 py-3 active:opacity-80 disabled:opacity-50"
                        disabled={busy}
                        onPress={onUnlock}
                    >
                        <Text className="font-sans-semibold text-accent-foreground text-body">
                            {t(busy ? "transaction.lock.checking" : "transaction.lock.unlock")}
                        </Text>
                    </Pressable>

                    {message ? <Text className="text-label text-muted text-center">{message}</Text> : null}
                </View>
            </View>
        </PrivacyLock>
    );
}
