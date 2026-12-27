import * as Cause from "effect/Cause";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { useRef, useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import type { OnboardingPicks } from "@/domain/onboarding-picks";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { setOnboardingPicksCommand } from "@/state/onboarding-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** Saves a step's answer, then moves on: once per tap, and never from a screen the user already left. */
export function useSavePicks(next: Href) {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const haptics = useHaptics();
    const { edit } = useLocalSearchParams<{ edit?: string }>();
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const answering = useRef(false);

    const release = () => {
        answering.current = false;
        setBusy(false);
    };
    useFocusEffect(() => {
        release();
        return release;
    });

    const store = useAtomAction(
        setOnboardingPicksCommand,
        {
            onFailure: (cause) => {
                console.error("Saving the onboarding answer failed", Cause.squash(cause));
                haptics("error");
                release();
                setFailed(true);
            },
            onSuccess: () => {
                if (!answering.current) {
                    return;
                }
                if (edit === "1") {
                    router.back();
                    return;
                }
                router.push(next);
            },
        },
        SILENT
    );

    /** Takes the tap; `answer` may wait on a permission sheet, and leaving meanwhile calls the save off. */
    const save = async (answer: () => Partial<OnboardingPicks> | Promise<Partial<OnboardingPicks>>) => {
        if (answering.current) {
            return;
        }
        answering.current = true;
        setBusy(true);
        setFailed(false);
        const picks = await answer();
        if (answering.current) {
            store({ db, picks });
        }
    };

    return { busy, error: failed ? t("onboarding.currency.saveFailed.body") : null, save };
}
