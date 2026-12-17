import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FirstRun } from "@/components/first-run";
import type { OriPose } from "@/components/ori";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { Meta } from "@/data/app-meta-core";
import type { ProSetupStep } from "@/domain/pro-setup";
import { useShortOnboarding } from "@/hooks/use-onboarding-arm";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useOnUnmount, useWhen } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { useOnboardingBankDue } from "@/screens/onboarding/bank";
import { useProSetupStepPress, useProTutorialSteps } from "@/screens/paywall/use-pro-setup-steps";
import type { ProTutorialStepId } from "@/screens/paywall/use-pro-setup-steps";
import { SILENT } from "@/state/atom-command";
import { openProTutorialCommand } from "@/state/short-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

const COPY = {
    autolog: {
        action: "pro.tutorial.autolog.action",
        body: "pro.tutorial.autolog.body",
        pose: "point",
        title: "pro.tutorial.autolog.title",
    },
    bank: {
        action: "pro.tutorial.bank.action",
        body: "pro.tutorial.bank.body",
        pose: "point",
        title: "pro.tutorial.bank.title",
    },
    connect: {
        action: "pro.tutorial.connect.sync",
        body: "pro.tutorial.connect.body",
        pose: "happy",
        title: "pro.tutorial.connect.title",
    },
} as const satisfies Record<
    ProTutorialStepId,
    {
        readonly action: TranslationKey;
        readonly body: TranslationKey;
        readonly pose: OriPose;
        readonly title: TranslationKey;
    }
>;

function TutorialProgress({ current, total }: { current: number; total: number }) {
    const insets = useSafeAreaInsets();
    const progress = total === 0 ? 0 : Math.round((current / total) * 100);
    return (
        <View className="absolute right-6 left-6" pointerEvents="none" style={{ top: insets.top + 10 }}>
            <View className="flex-row items-center gap-3">
                <View className="bg-fr-rule flex-1 overflow-hidden rounded-full" style={{ height: 3 }}>
                    <View className="bg-fr-vermilion h-full rounded-full" style={{ width: `${progress}%` }} />
                </View>
                <Text className="text-fr-muted text-footnote font-mono">{`${current}/${total}`}</Text>
            </View>
        </View>
    );
}

export function ProTutorial() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const shortArm = useShortOnboarding();
    // Read once: opening clears the flag, and a link with nothing due has nothing to show.
    const [admitted] = useState(() => shortArm && Meta.getSync(db, "proTutorialDue"));
    const entitlement = useRevenueCat();
    const term = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(entitlement.kind !== "unconfigured")),
        () => UNKNOWN_PRO_TERM
    );
    const bankAvailable = useOnboardingBankDue();
    const steps = useProTutorialSteps(term.banking, bankAvailable);
    const press = useProSetupStepPress("post_purchase");
    const openTutorial = useAtomAction(
        openProTutorialCommand,
        { onFailure: (cause) => console.warn("[outlayr] opening the Pro tutorial failed", Cause.squash(cause)) },
        SILENT
    );
    const [index, setIndex] = useState(0);
    const tapped = useRef(new Set<ProTutorialStepId>());
    const active = useRef(false);
    const shown = useRef(false);
    const finished = useRef(false);
    const visible = steps.filter((step) => !step.done);
    const currentIndex = Math.min(index, Math.max(visible.length - 1, 0));
    const step = visible[currentIndex] ?? null;

    const doneCount = () => steps.filter((candidate) => candidate.done || tapped.current.has(candidate.id)).length;
    const finish = () => {
        if (!active.current || finished.current) {
            return;
        }
        finished.current = true;
        posthog?.capture("pro_tutorial_completed", { steps_done: doneCount() });
    };

    useWhen(admitted, () => {
        if (active.current) {
            return undefined;
        }
        active.current = true;
        openTutorial(db);
        if (!shown.current) {
            shown.current = true;
            posthog?.capture("pro_tutorial_shown");
        }
        return undefined;
    });

    useWhen(!admitted, () => {
        router.back();
        return undefined;
    });

    useWhen(admitted && visible.length === 0, () => {
        finish();
        router.back();
        return undefined;
    });

    useOnUnmount(() => {
        finish();
    });

    if (!admitted || step === null) {
        return null;
    }

    const copy = COPY[step.id];
    const actions = new Set(step.actions);
    const skip = () => {
        if (currentIndex + 1 < visible.length) {
            setIndex(currentIndex + 1);
            return;
        }
        finish();
        router.back();
    };

    function act(stepId: ProTutorialStepId, action: ProSetupStep) {
        if (finished.current) {
            return;
        }
        tapped.current.add(stepId);
        finish();
        press(action);
    }

    const profileLink = { label: t("pro.tutorial.connect.profiles"), onPress: () => act(step.id, "profiles") };
    const skipLink = { label: t("pro.tutorial.skip"), onPress: () => skip() };

    return (
        <View className="bg-fr-ground flex-1">
            <FirstRun
                action={{
                    label: t(copy.action),
                    onPress: () => act(step.id, step.actions[0] ?? "autolog"),
                }}
                body={t(copy.body)}
                key={step.id}
                layout="stage"
                links={step.id === "connect" && actions.has("profiles") ? [profileLink, skipLink] : [skipLink]}
                ori={{ pose: copy.pose }}
                title={t(copy.title)}
            />
            <TutorialProgress current={currentIndex + 1} total={visible.length} />
        </View>
    );
}
