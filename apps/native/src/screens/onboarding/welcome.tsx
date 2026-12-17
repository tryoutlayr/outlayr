import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";

import { FirstRun } from "@/components/first-run";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { formatAmount } from "@/domain/money";
import { welcomeExampleAmount } from "@/domain/welcome-example";
import { useLanguage, useTranslation } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { useWhen } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { posthog } from "@/lib/posthog";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { finishAsExistingCommand } from "@/state/settings-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { ExistingAccountSheet } from "./existing-account-sheet";
import { WelcomeGoals } from "./goal";
import { QuietReceiptRow } from "./receipt-parts";
import { existingHeldForSignIn, holdExistingForSignIn } from "./scan-sign-in";

export function OnboardingWelcome({ short }: { short: boolean }) {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const haptics = useHaptics();
    const currency = useGlobalCurrency(db);
    const example = welcomeExampleAmount(currency);
    const { gate } = useAuthSession();
    const [hop, setHop] = useState(0);
    const [signInOpen, setSignInOpen] = useState(false);
    const finishing = useRef(false);

    const finishAsExisting = useAtomAction(
        finishAsExistingCommand,
        {
            onFailure: (cause) => {
                console.error("Finishing as an existing account failed", Cause.squash(cause));
                finishing.current = false;
                notifyFailure({
                    body: t("onboarding.currency.saveFailed.body"),
                    title: t("onboarding.currency.saveFailed.title"),
                });
            },
        },
        SILENT
    );
    const finish = () => {
        if (finishing.current) {
            return;
        }
        finishing.current = true;
        finishAsExisting({
            code: currency,
            db,
            track: () => posthog?.capture("onboarding_currency_saved", { onboarding_path: "finish" }),
        });
    };

    const existingAccount = () => {
        if (authClient === null || gate === "signed-in") {
            finish();
            return;
        }
        setSignInOpen(true);
    };

    useWhen(gate === "signed-in" && existingHeldForSignIn(), () => {
        if (!existingHeldForSignIn()) {
            return;
        }
        holdExistingForSignIn(false);
        setSignInOpen(false);
        finish();
    });

    const welcome = {
        title: t("onboarding.welcome.title"),
        body: t("onboarding.welcome.body"),
        links: [
            {
                label: t("appImport.welcome.switching"),
                onPress: () => {
                    holdExistingForSignIn(false);
                    router.push("/onboarding/import");
                },
            },
            { label: t("onboarding.currency.shortcut"), onPress: existingAccount },
        ],
        ori: {
            hop,
            onPress: () => {
                haptics("light");
                setHop((count) => count + 1);
            },
            pose: "cover",
            wave: true,
        },
    } as const;

    return (
        <>
            {short ? (
                <FirstRun {...welcome} layout="stage">
                    <WelcomeGoals />
                </FirstRun>
            ) : (
                <FirstRun
                    {...welcome}
                    action={{
                        label: t("onboarding.welcome.start"),
                        onPress: () => {
                            // Only a sign-in begun here should finish as an existing account.
                            holdExistingForSignIn(false);
                            router.push("/onboarding/goal");
                        },
                    }}
                    coverLine={
                        example === null ? undefined : (
                            <QuietReceiptRow
                                label={t("onboarding.welcome.today")}
                                value={t("onboarding.welcome.left", {
                                    amount: formatAmount(example, currency, false, language),
                                })}
                            />
                        )
                    }
                    layout="cover"
                />
            )}
            {authClient === null ? null : (
                <ExistingAccountSheet client={authClient} onOpenChange={setSignInOpen} open={signInOpen} />
            )}
        </>
    );
}
