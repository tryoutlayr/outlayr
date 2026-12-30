import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";

import { ToggleRow } from "@/components/list/list-row";
import { StepFrame } from "@/components/ori-step/step-frame";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { numpadToNumber } from "@/domain/numpad";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { legalUrl } from "@/lib/legal-url";
import { notifyFailure } from "@/lib/notify";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomCommand } from "@/state/use-atom-command";

import { LiveReceipt } from "./live-receipt";
import { STEP_PROGRESS } from "./progress";

export function useAnalyticsChoices() {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const saveChoice = useAtomCommand(setBoolSettingCommand);
    const storedUsage = useMeta(db, "shareAnalytics");
    const storedCrashReports = useMeta(db, "shareCrashReports");
    const [usage, setUsage] = useState(storedUsage);
    const [crashReports, setCrashReports] = useState(storedCrashReports);

    const save = async () => {
        const analyticsSaved = await saveChoice({ db, key: "shareAnalytics", value: usage });
        const crashSaved = await saveChoice({ db, key: "shareCrashReports", value: crashReports });
        if (AsyncResult.isSuccess(analyticsSaved) && AsyncResult.isSuccess(crashSaved)) {
            return true;
        }
        notifyFailure({ title: t("onboarding.currency.saveFailed.title") });
        return false;
    };

    const footnote = (
        <>
            {t("onboarding.analytics.footnote")}{" "}
            <Text
                accessibilityRole="link"
                className="text-fr-ink underline"
                onPress={() => openInAppBrowser(legalUrl("privacy", language))}
            >
                {t("aiConsent.privacy")}
            </Text>
        </>
    );
    const toggles = (
        <View className="border-fr-rule border-t">
            <ToggleRow
                detail={t("onboarding.analytics.crashReportsDetail")}
                icon="Bug01"
                onValueChange={setCrashReports}
                title={t("onboarding.analytics.crashReports")}
                value={crashReports}
            />
            <ToggleRow
                detail={t("onboarding.analytics.usageDetail")}
                icon="ChartBarIncreasing"
                onValueChange={setUsage}
                title={t("onboarding.analytics.usage")}
                value={usage}
            />
        </View>
    );
    return { footnote, save, toggles };
}

export function OnboardingAnalytics() {
    const router = useRouter();
    const t = useTranslation();
    // Passed on whole: the plan needs the amount together with the currency it was typed in.
    const typed = useLocalSearchParams<{ amount?: string; currency?: string }>();
    const { amount } = typed;
    const answering = useRef(false);
    const { footnote, save, toggles } = useAnalyticsChoices();
    const answer = async () => {
        if (answering.current) {
            return;
        }
        answering.current = true;
        const saved = await save();
        answering.current = false;
        if (saved) {
            router.push({ params: typed, pathname: "/onboarding/plan" });
        }
    };

    return (
        <StepFrame
            action={{ label: t("common.continue"), onPress: answer }}
            aside={<LiveReceipt month={numpadToNumber(amount ?? "")} ori={{ pose: "happy" }} through="done" />}
            body={t("onboarding.analytics.body")}
            footnote={footnote}
            layout="stage"
            ori={{ pose: "happy" }}
            oriTitle={t("onboarding.ori.analytics.title")}
            progress={STEP_PROGRESS.analytics}
            step="analytics"
            title={t("onboarding.analytics.title")}
        >
            {toggles}
        </StepFrame>
    );
}
