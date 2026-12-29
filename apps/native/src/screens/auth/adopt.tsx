import { useState } from "react";
import { Pressable, View } from "react-native";

import { FirstRun } from "@/components/first-run";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { ADOPTION_CHOICES, isDestructiveChoice } from "@/domain/ledger-adoption";
import type { AdoptionChoice, AdoptionQuestion } from "@/domain/ledger-adoption";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { useLedgerAdoption } from "@/lib/ledger-adoption";
import { SILENT } from "@/state/atom-command";
import { signOutCommand } from "@/state/cloud-commands";
import { useAtomAction } from "@/state/use-atom-action";

// The stack leaves this route by itself once nobody is signed in.
const stay = () => undefined;

const QUESTIONS = {
    anothers: { body: "auth.adopt.anothers.body", title: "auth.adopt.anothers.title" },
    both: { body: "auth.adopt.body", title: "auth.adopt.title" },
    "both-anothers": { body: "auth.adopt.bothAnothers.body", title: "auth.adopt.title" },
} satisfies Record<AdoptionQuestion, { body: TranslationKey; title: TranslationKey }>;

const ADD = { body: "auth.adopt.add.body", title: "auth.adopt.add.title" } as const;

const CHOICES = {
    "keep-account": { body: "auth.adopt.keepAccount.body", title: "auth.adopt.keepAccount.title" },
    "keep-local": { body: "auth.adopt.keepLocal.body", title: "auth.adopt.keepLocal.title" },
    merge: { body: "auth.adopt.merge.body", title: "auth.adopt.merge.title" },
    "start-empty": { body: "auth.adopt.startEmpty.body", title: "auth.adopt.startEmpty.title" },
} satisfies Record<AdoptionChoice, { body: TranslationKey; title: TranslationKey }>;

type DestructiveChoice = Exclude<AdoptionChoice, "merge">;

const CONFIRM = {
    "keep-account": "auth.adopt.confirm.keepAccount",
    "keep-local": "auth.adopt.confirm.keepLocal",
    "start-empty": "auth.adopt.confirm.startEmpty",
} satisfies Record<DestructiveChoice, TranslationKey>;

// What another account synced is still on it, so only the rest is lost.
const confirmBody = (choice: DestructiveChoice, question: AdoptionQuestion) =>
    CONFIRM[question === "both-anothers" && choice === "keep-account" ? "start-empty" : choice];

export function LedgerAdoption() {
    const { choose, failed, question, status } = useLedgerAdoption();
    const db = useDatabase();
    const { accountId } = useAuthSession();
    const [leaving, setLeaving] = useState(false);
    const [stayed, setStayed] = useState(false);
    const signOut = useAtomAction(
        signOutCommand,
        { onFailure: () => setStayed(true), onSettled: () => setLeaving(false) },
        SILENT
    );

    // The stack opens this route while the check still runs, under a cover that a screen reader can see through.
    if (question === null || (status !== "ask" && status !== "working")) {
        return null;
    }

    return (
        <LedgerQuestion
            failed={failed || stayed}
            onChoose={(choice) => {
                setStayed(false);
                choose(choice);
            }}
            onSignOut={() => {
                if (accountId === null || authClient === null) {
                    return;
                }
                setLeaving(true);
                setStayed(false);
                signOut({ accountId, allowLocal: stay, client: authClient, db, navigateToLedger: stay });
            }}
            question={question}
            working={status === "working" || leaving}
        />
    );
}

export function LedgerQuestion({
    failed,
    onChoose,
    onSignOut,
    question,
    working,
}: {
    failed: boolean;
    onChoose: (choice: AdoptionChoice) => void;
    onSignOut: () => void;
    question: AdoptionQuestion;
    working: boolean;
}) {
    const [confirming, setConfirming] = useState<DestructiveChoice | null>(null);
    const t = useTranslation();
    const choices = ADOPTION_CHOICES[question];

    if (confirming) {
        return (
            <FirstRun
                body={t(confirmBody(confirming, question))}
                layout="plain"
                scrolls
                title={t("auth.adopt.confirm.title")}
            >
                <View className="gap-3 pt-6">
                    <Pressable
                        accessibilityRole="button"
                        className="bg-accent items-center rounded-full px-7 py-3.5 active:opacity-80 disabled:opacity-50"
                        disabled={working}
                        onPress={() => setConfirming(null)}
                    >
                        <Text className="font-sans-semibold text-accent-foreground text-body">{t("common.back")}</Text>
                    </Pressable>
                    <Pressable
                        accessibilityRole="button"
                        className="border-danger items-center rounded-full border px-7 py-3.5 active:opacity-80 disabled:opacity-50"
                        disabled={working}
                        onPress={() => {
                            setConfirming(null);
                            onChoose(confirming);
                        }}
                    >
                        <Text className="font-sans-semibold text-body text-danger">
                            {t("auth.adopt.confirm.proceed")}
                        </Text>
                    </Pressable>
                </View>
            </FirstRun>
        );
    }

    return (
        <FirstRun body={t(QUESTIONS[question].body)} layout="stage" scrolls title={t(QUESTIONS[question].title)}>
            <View className="border-border border-t">
                {choices.map((choice, index) => {
                    const copy = question === "anothers" && choice === "merge" ? ADD : CHOICES[choice];
                    return (
                        <Choice
                            body={t(copy.body)}
                            disabled={working}
                            key={choice}
                            number={index + 1}
                            onPress={() => {
                                if (isDestructiveChoice(choice)) {
                                    setConfirming(choice);
                                    return;
                                }
                                onChoose(choice);
                            }}
                            title={t(copy.title)}
                        />
                    );
                })}
                {/* Whoever these entries are of can come back for them. A guest's have nobody else to wait for. */}
                {question === "both" ? null : (
                    <Choice
                        body={t("auth.adopt.signOut.body")}
                        disabled={working}
                        number={choices.length + 1}
                        onPress={onSignOut}
                        title={t("settings.account.signOut")}
                    />
                )}
            </View>

            {working ? (
                <Text className="text-muted text-subtitle pt-4 text-center">{t("auth.adopt.working")}</Text>
            ) : null}
            {failed ? (
                <Text className="text-danger text-subtitle pt-4 leading-snug">{t("auth.adopt.failed")}</Text>
            ) : null}
        </FirstRun>
    );
}

function Choice({
    body,
    disabled,
    number,
    onPress,
    title,
}: {
    body: string;
    disabled: boolean;
    number: number;
    onPress: () => void;
    title: string;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            className="border-border flex-row gap-4 border-b py-5 active:opacity-60 disabled:opacity-50"
            disabled={disabled}
            onPress={onPress}
        >
            <MonoLabel className="w-6 pt-1">{String(number).padStart(2, "0")}</MonoLabel>
            <View className="flex-1 gap-1">
                <Text className="font-sans-semibold text-callout text-foreground">{title}</Text>
                <Text className="text-muted text-subtitle leading-snug">{body}</Text>
            </View>
        </Pressable>
    );
}
