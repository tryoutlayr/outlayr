import * as Cause from "effect/Cause";
import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import { ProviderSignInButtons } from "@/components/account/provider-sign-in-buttons";
import { SmileProgress } from "@/components/first-run-parts";
import { StepFrame } from "@/components/ori-step/step-frame";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useTranslation } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useLedgerAdoption } from "@/lib/ledger-adoption";
import { useWhen } from "@/lib/lifecycle";
import { ScanFlowScreen } from "@/screens/transaction/scan";
import { SILENT } from "@/state/atom-command";
import { saveScanFirstEntryCommand } from "@/state/onboarding-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { useFinishOnboarding } from "./finish";
import { firstEntryHref } from "./first-entry-seed";
import { SHORT_STEP_PROGRESS, useEntryProgress } from "./progress";
import { useEntrySignIn } from "./scan-sign-in";
import type { AuthClient } from "./scan-sign-in";

export function OnboardingScan() {
    const gate = useAiGate();
    if (gate !== "signed-in") {
        return <ScanSignIn />;
    }
    return (
        <EntryAdoptionGate door="scan">
            <Stack.Screen options={{ headerShown: false }} />
            <ScanEntry />
        </EntryAdoptionGate>
    );
}

export function EntryAdoptionGate({ children, door }: { children: ReactNode; door: "scan" | "voice" }) {
    const scanProgress = useEntryProgress("scan");
    const { status } = useLedgerAdoption();
    const { clearFailed, failed, finish } = useFinishOnboarding();
    const t = useTranslation();
    const asked = status === "ask";
    useWhen(asked, () => {
        finish();
    });
    if (failed !== null) {
        return (
            <>
                {/* The wait below hid the scan step's header, and a route keeps the options a screen last set. */}
                <Stack.Screen options={{ headerShown: door === "scan" }} />
                <StepFrame
                    step="first-entry"
                    action={{
                        label: t("common.retry"),
                        onPress: () => {
                            clearFailed();
                            finish();
                        },
                    }}
                    error={failed}
                    layout="plain"
                    progress={door === "voice" ? SHORT_STEP_PROGRESS.voice : scanProgress}
                    title={t(door === "voice" ? "onboarding.voice.signInTitle" : "onboarding.scan.signInTitle")}
                />
            </>
        );
    }
    if (status !== "settled") {
        // Only someone signed in gets here. The cover over adoption lifts before this screen hears of it, and is
        // off while they choose between ledgers, so the sign-in step and its header would flash at them.
        return (
            <>
                <Stack.Screen options={{ headerShown: false }} />
                <View className="bg-fr-ground flex-1" />
            </>
        );
    }
    return children;
}

function ScanEntry() {
    const short = useShortOnboarding();
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const currency = useGlobalCurrency(db);
    const typeInstead = () => router.back();
    const recordSaved = useAtomAction(
        saveScanFirstEntryCommand,
        {
            onFailure: (cause) => console.error("Marking the scanned first entry failed", Cause.squash(cause)),
            onSettled: () => router.dismissTo({ params: { scanned: "1" }, pathname: "/onboarding/first-entry" }),
        },
        SILENT
    );
    return (
        <View className="pt-safe bg-background flex-1">
            {short ? (
                <View className="items-center pt-4">
                    <SmileProgress value={SHORT_STEP_PROGRESS.scan} />
                </View>
            ) : null}
            <ScanFlowScreen
                limitFallback={{ label: t("onboarding.firstEntry.type"), onPress: typeInstead }}
                onNeedsForm={(draft) => router.dismissTo(firstEntryHref(draft, currency))}
                onSaved={() => recordSaved(db)}
            />
        </View>
    );
}

function ScanSignIn() {
    if (authClient === null) {
        return <ScanSignInUnavailable />;
    }
    return <ScanSignInButtons client={authClient} />;
}

function ScanSignInUnavailable() {
    const progress = useEntryProgress("scan");
    const router = useRouter();
    const t = useTranslation();
    return (
        <StepFrame
            step="first-entry"
            body={t("onboarding.scan.signInBody")}
            layout="plain"
            progress={progress}
            skip={{ label: t("onboarding.firstEntry.type"), onPress: () => router.back() }}
            title={t("onboarding.scan.signInTitle")}
        />
    );
}

function ScanSignInButtons({ client }: { client: AuthClient }) {
    const progress = useEntryProgress("scan");
    const router = useRouter();
    const t = useTranslation();
    const { restoring, signIn } = useEntrySignIn(client);
    return (
        <StepFrame
            step="first-entry"
            body={t("onboarding.scan.signInBody")}
            error={signIn.error}
            layout="plain"
            progress={progress}
            skip={{ label: t("onboarding.firstEntry.type"), onPress: () => router.back() }}
            title={t("onboarding.scan.signInTitle")}
        >
            <ProviderSignInButtons busy={signIn.busy} disabled={restoring} start={signIn.start} />
        </StepFrame>
    );
}
