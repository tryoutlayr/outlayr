import * as Cause from "effect/Cause";
import { useNetworkState } from "expo-network";
import type { ReactNode } from "react";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { BusyText } from "@/components/busy-text";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { Meta } from "@/data/app-meta-core";
import { profileRegistry } from "@/data/profile-registry";
import { useLongWait } from "@/hooks/use-long-wait";
import { useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";
import { useAuthSession } from "@/lib/auth-session";
import { useLedgerAdoption } from "@/lib/ledger-adoption";
import { notifyFailure } from "@/lib/notify";
import { SILENT } from "@/state/atom-command";
import { leaveForPersonalCommand } from "@/state/profiles-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

// A cover over `children`, like `AppLockGate`: a navigator unmounted mid-restore loses its stack.
export function AuthCover({ children }: { children: ReactNode }) {
    const covered = useAuthCovered();

    return (
        <View className="flex-1">
            <View
                accessibilityElementsHidden={covered}
                className="flex-1"
                importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
            >
                {children}
            </View>
            {covered ? <RestoringScreen /> : null}
        </View>
    );
}

export function useAuthCovered(): boolean {
    const { gate } = useAuthSession();
    const { status } = useLedgerAdoption();
    return gate === "restoring" || status === "resolving";
}

function RestoringScreen() {
    const colors = useColors();
    const t = useTranslation();
    const slow = useLongWait(true);
    const offline = useNetworkState().isConnected === false;
    const { accountId } = useAuthSession();
    // Personal is held too until its own check has gone through once, so before that it is no way out.
    const personalOpens =
        accountId !== null &&
        activeProfileId() !== undefined &&
        Meta.getSync(profileRegistry(), "ledgerAdoption") === accountId;

    return (
        <View
            accessibilityLiveRegion="polite"
            accessibilityViewIsModal
            className="bg-background absolute inset-0 items-center justify-center gap-6 px-8"
        >
            {slow && offline ? (
                <Text className="text-muted text-subtitle text-center">{t("recovery.offline")}</Text>
            ) : null}
            {slow && !offline ? (
                // iOS leaves the masked text out of the accessibility tree.
                <View accessible accessibilityLabel={t("auth.restoring.title")} accessibilityRole="text">
                    <BusyText className="text-subtitle" color={colors.muted}>
                        {t("auth.restoring.title")}
                    </BusyText>
                </View>
            ) : null}
            {slow && personalOpens ? <PersonalButton /> : null}
        </View>
    );
}

function PersonalButton() {
    const db = useDatabase();
    const t = useTranslation();
    const [leaving, setLeaving] = useState(false);
    const leave = useAtomAction(
        leaveForPersonalCommand,
        {
            // The switch reloads the app, so only a failure gives the button back.
            onFailure: (cause) => {
                setLeaving(false);
                console.warn("[outlayr] leaving a held profile failed", Cause.pretty(cause));
                notifyFailure({ title: t("profiles.error.switchFailed") });
            },
        },
        SILENT
    );

    return (
        <Pressable
            accessibilityRole="button"
            className="bg-accent rounded-full px-6 py-3 active:opacity-80 disabled:opacity-50"
            disabled={leaving}
            onPress={() => {
                setLeaving(true);
                leave(db);
            }}
        >
            <Text className="font-sans-semibold text-accent-foreground text-body text-center">
                {t("settings.banks.gate.personal.action")}
            </Text>
        </Pressable>
    );
}
