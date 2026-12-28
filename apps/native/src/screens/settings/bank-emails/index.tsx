import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import type { AlertButton } from "react-native";

import { AmountsHiddenContext, RowAmount } from "@/components/amount-text";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow, SettingsSection, ToggleRow } from "@/components/list/list-row";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { useNow } from "@/data/use-now";
import { useSyncStatus } from "@/data/use-sync-status";
import { atDailyLimit, forwardedByHand, hasLanded } from "@/domain/bank-email";
import type { BankEmailOn } from "@/domain/bank-email";
import { GUIDE_STEPS, isWatching } from "@/domain/bank-email-guide";
import type { BankEmailGuide } from "@/domain/bank-email-guide";
import { useBankEmailSources, useBankMail } from "@/hooks/use-bank-emails";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useProEntitled } from "@/hooks/use-pro-locked";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { legalUrl } from "@/lib/legal-url";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import {
    keepBankEmailByHandCommand,
    replaceBankEmailAddressCommand,
    resumeBankEmailCommand,
    turnOffBankEmailCommand,
    turnOnBankEmailCommand,
} from "@/state/bank-email-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { inPersonal } from "./gate";
import { useGuide, useOpenGuide } from "./guide-place";
import { MailList, useMailItems } from "./mail-list";
import {
    BankNameMark,
    Body,
    CopyField,
    LoadingStep,
    MAIL_NAMES,
    Note,
    SectionLink,
    StepHeading,
    StepScreen,
    TextLink,
    useGetHelp,
} from "./parts";
import { useBankEmailReview } from "./use-review-items";

export const BankEmails = inPersonal(({ setup }) => {
    const t = useTranslation();
    const hidden = useSetting("hideAmounts");
    const help = useGetHelp();
    const entitled = useProEntitled();
    const router = useRouter();

    switch (setup.kind) {
        // The gate already sends the second one back to Settings.
        case "loading":
        case "unavailable": {
            return <LoadingStep />;
        }
        case "error": {
            return (
                <StepScreen link={help}>
                    <View className="pt-4">
                        <InlineFailure message={t("settings.bankEmails.failed")} />
                    </View>
                </StepScreen>
            );
        }
        case "signedOut": {
            return entitled ? (
                <StepScreen
                    action={{ label: t("settings.sync.navTitle"), onPress: () => router.push("/settings/sync") }}
                    link={help}
                >
                    <ProExample />
                </StepScreen>
            ) : (
                <ProIntro />
            );
        }
        case "notPro": {
            return <ProIntro />;
        }
        case "off": {
            return <TurnOn />;
        }
        case "creating": {
            return (
                <StepScreen link={help}>
                    <StepHeading
                        body={t("settings.bankEmails.creating.body")}
                        title={t("settings.bankEmails.creating.title")}
                    />
                </StepScreen>
            );
        }
        case "full":
        case "late": {
            return <NoAddress reason={setup.kind} />;
        }
        case "on": {
            return (
                <AmountsHiddenContext value={hidden}>
                    <TurnedOn setup={setup} />
                </AmountsHiddenContext>
            );
        }
        default: {
            const unhandled: never = setup;
            return unhandled;
        }
    }
});

const EXAMPLE = { amount: 864.2, bank: "Banesco", card: "4816", currency: "VES", reference: "7842916" } as const;

function ProExample() {
    const t = useTranslation();
    const amount = (
        <RowAmount amount={EXAMPLE.amount} code={EXAMPLE.currency} income={false} isFuture={false} showCents />
    );
    const card = `••${EXAMPLE.card}`;
    return (
        <>
            <StepHeading title={t("settings.bankEmails.pro.title")} />
            <SettingsSection title={t("settings.bankEmails.pro.forward")}>
                <View className="gap-1.5 pt-3">
                    <View className="flex-row items-center gap-3">
                        <BankNameMark name={EXAMPLE.bank} />
                        <Text className="text-foreground text-body font-sans-semibold flex-1">{EXAMPLE.bank}</Text>
                        {amount}
                    </View>
                    <Body>{t("settings.bankEmails.pro.card", { card })}</Body>
                    <Note>{t("settings.bankEmails.pro.reference", { reference: EXAMPLE.reference })}</Note>
                </View>
            </SettingsSection>
            <SettingsSection title={t("settings.bankEmails.pro.ready")}>
                <View className="border-border flex-row items-center gap-3 border-b py-3">
                    <BankNameMark name={EXAMPLE.bank} />
                    <View className="flex-1 gap-0.5">
                        <Text className="text-foreground text-body">{t("settings.bankEmails.cardPurchase")}</Text>
                        <Text className="text-muted text-footnote">{`${EXAMPLE.bank} ${card}`}</Text>
                    </View>
                    {amount}
                </View>
            </SettingsSection>
            <Note className="pt-5">{t("settings.bankEmails.pro.only")}</Note>
        </>
    );
}

function ProIntro() {
    const t = useTranslation();
    const router = useRouter();
    const openPaywall = useOpenPaywall();
    return (
        <StepScreen
            action={{ label: t("settings.bankEmails.pro.see"), onPress: () => openPaywall("bank_emails") }}
            link={{ label: t("settings.bankEmails.pro.notNow"), onPress: () => router.back() }}
        >
            <ProExample />
        </StepScreen>
    );
}

/** Asks for an address, or for reading again under the current consent, and says why the server refused. */
function useTurnOn({ consented }: { consented: boolean }) {
    const t = useTranslation();
    const haptics = useHaptics();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const [withdrawn, setWithdrawn] = useState(false);
    const fail = (message: string) => {
        haptics("error");
        setFailure(message);
    };
    const run = useAtomAction(
        turnOnBankEmailCommand,
        {
            onFailure: () => fail(t("settings.bankEmails.failed")),
            onSettled: () => setBusy(false),
            onSuccess: ({ kind }) => {
                if (kind === "needsConsent" && !consented) {
                    setWithdrawn(true);
                    return;
                }
                if (kind === "tooMany" || kind === "needsConsent" || kind === "unavailable" || kind === "notPro") {
                    fail(t(`settings.bankEmails.refused.${kind}`));
                    return;
                }
                haptics("success");
            },
        },
        SILENT
    );
    return {
        busy: busy ? t("settings.bankEmails.creating.busy") : null,
        failure,
        turnOn: () => {
            setBusy(true);
            setFailure(null);
            run({ consented });
        },
        /** The permission was taken back on another device, so it has to be asked for again. */
        withdrawn,
    };
}

function TurnOn({ resuming = false }: { resuming?: boolean }) {
    const t = useTranslation();
    const [allowed, setAllowed] = useState(false);
    const { busy, failure, turnOn } = useTurnOn({ consented: true });
    const { language } = useLanguage();
    const help = useGetHelp();
    // The server files into the synced ledger, so on one that never synced the emails would have nowhere to go.
    const needsSync = !useSyncStatus(useDatabase()).enabled && !resuming;
    return (
        <StepScreen
            action={{
                busy,
                disabled: !allowed || needsSync,
                label: t(resuming ? "settings.bankEmails.resume" : "settings.bankEmails.off.show"),
                onPress: turnOn,
            }}
            link={help}
        >
            {resuming ? (
                <StepHeading
                    body={t("settings.bankEmails.consent.body")}
                    title={t("settings.bankEmails.paused.title")}
                />
            ) : (
                <StepHeading body={t("settings.bankEmails.off.body")} title={t("settings.bankEmails.off.title")} />
            )}
            <SettingsSection title={t("settings.bankEmails.off.before")}>
                <View className="gap-1.5 pt-3">
                    <Body>{t("settings.bankEmails.off.only")}</Body>
                    <Note>{t("settings.bankEmails.off.review")}</Note>
                </View>
                <ToggleRow
                    icon="Sparkles"
                    onValueChange={setAllowed}
                    title={t("settings.bankEmails.off.consent")}
                    titleLines={4}
                    value={allowed}
                />
                <SyncRow />
            </SettingsSection>
            <Text className="text-muted text-subtitle pt-4 pb-3 leading-[21px]">
                {t("settings.bankEmails.off.whoReads")}{" "}
                <Text
                    accessibilityRole="link"
                    className="text-tint"
                    onPress={() => openInAppBrowser(legalUrl("privacy", language, "ai"))}
                >
                    {t("aiConsent.privacy")}
                </Text>
            </Text>
            <InlineFailure message={failure} />
            {resuming ? <TurnOffFooter /> : null}
        </StepScreen>
    );
}

/** Entries reach the phone by sync, so with sync off the emails would be read and never seen here. */
function SyncRow() {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    if (useSyncStatus(db).enabled) {
        return null;
    }
    return (
        <LinkRow
            detail={t("settings.bankEmails.needsSync")}
            icon="Cloud"
            onPress={() => router.push("/settings/sync")}
            title={t("settings.sync.navTitle")}
            value={t("settings.sync.off")}
        />
    );
}

function NoAddress({ reason }: { reason: "full" | "late" }) {
    const t = useTranslation();
    const { busy, failure, turnOn, withdrawn } = useTurnOn({ consented: false });
    const help = useGetHelp();
    if (withdrawn) {
        return <TurnOn resuming />;
    }
    return (
        <StepScreen action={{ busy, label: t("common.retry"), onPress: turnOn }} link={help}>
            <StepHeading
                body={t(`settings.bankEmails.${reason}.body`)}
                title={t(`settings.bankEmails.${reason}.title`)}
            />
            <View className="pt-4">
                <InlineFailure message={failure} />
            </View>
        </StepScreen>
    );
}

function TurnedOn({ setup }: { setup: BankEmailOn }) {
    const db = useDatabase();
    const now = useNow();
    const { loaded, recent, senders } = useBankMail();
    const { guide } = useGuide();
    const byHand = useMeta(db, "bankEmailByHand");

    if (setup.paused === "proEnded") {
        return <ProEnded />;
    }
    if (setup.paused === "consent") {
        return <TurnOn resuming />;
    }
    if (setup.paused === "user") {
        return <PausedByUser />;
    }
    if (!loaded) {
        return <LoadingStep />;
    }
    if (atDailyLimit(setup, recent, now)) {
        return <DailyLimit setup={setup} />;
    }
    const landed = recent.filter(hasLanded);
    if (recent.length === 0) {
        return <Waiting guide={guide} setup={setup} />;
    }
    const [only] = landed;
    if (only !== undefined && landed.length === 1 && guide === null && !byHand && forwardedByHand(only, senders)) {
        return <FirstLanded />;
    }
    return <Working guide={guide} setup={setup} />;
}

function AddressSection({ setup }: { setup: BankEmailOn }) {
    const t = useTranslation();
    const haptics = useHaptics();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const replace = useAtomAction(
        replaceBankEmailAddressCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailure(t("settings.bankEmails.failed"));
            },
            onSettled: () => setBusy(false),
            onSuccess: ({ kind }) => {
                if (kind === "creating") {
                    haptics("success");
                    return;
                }
                haptics("error");
                setFailure(t(kind === "off" ? "settings.bankEmails.failed" : `settings.bankEmails.refused.${kind}`));
            },
        },
        SILENT
    );
    const ask = () =>
        Alert.alert(t("settings.bankEmails.change.title"), t("settings.bankEmails.change.body"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => {
                    setBusy(true);
                    setFailure(null);
                    replace(undefined);
                },
                style: "destructive",
                text: t("settings.bankEmails.change.action"),
            },
        ]);
    return (
        <SettingsSection
            accessory={<SectionLink disabled={busy} label={t("settings.bankEmails.change.action")} onPress={ask} />}
            title={t("settings.bankEmails.address")}
        >
            <View className="gap-2 pt-3">
                <CopyField label={t("settings.bankEmails.address")} value={setup.address} />
                <InlineFailure message={failure} />
            </View>
        </SettingsSection>
    );
}

function Waiting({ guide, setup }: { guide: BankEmailGuide | null; setup: BankEmailOn }) {
    const t = useTranslation();
    const router = useRouter();
    const openGuide = useOpenGuide();
    return (
        <StepScreen
            action={{
                label: t(guide === null ? "settings.bankEmails.waiting.setUp" : "settings.bankEmails.resumeSetup"),
                onPress: () =>
                    guide === null ? router.push("/settings/integrations/emails/forwarding") : openGuide(guide),
                secondary: true,
            }}
            link={useGetHelp()}
        >
            <StepHeading body={t("settings.bankEmails.waiting.body")} title={t("settings.bankEmails.waiting.title")} />
            <AddressSection setup={setup} />
            <Note className="pt-2">{t("settings.bankEmails.keepYours")}</Note>
            <SettingsSection title={t("settings.bankEmails.waiting.first")}>
                <Body className="pt-3">{t("settings.bankEmails.waiting.leave")}</Body>
                <TextLink
                    label={t("settings.bankEmails.nothingArrived")}
                    onPress={() => router.push("/settings/integrations/emails/trouble")}
                />
                <SyncRow />
            </SettingsSection>
            <TurnOffFooter />
        </StepScreen>
    );
}

function FirstLanded() {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const items = useMailItems(db);
    const waiting = useBankEmailReview(db).length > 0;
    const keepByHand = useAtomAction(keepBankEmailByHandCommand, {}, SILENT);
    return (
        <StepScreen
            action={{
                label: t("settings.bankEmails.landed.setUp"),
                onPress: () => router.push("/settings/integrations/emails/forwarding"),
            }}
            link={{ label: t("settings.bankEmails.landed.keep"), onPress: () => keepByHand(db) }}
        >
            <StepHeading body={t("settings.bankEmails.landed.body")} title={t("settings.bankEmails.landed.title")} />
            {items.length > 0 ? (
                <SettingsSection
                    accessory={waiting ? <OpenReview label={t("settings.bankEmails.open")} /> : undefined}
                    title={t(waiting ? "settings.bankEmails.toReview" : "settings.bankEmails.recent")}
                >
                    <MailList db={db} items={items} />
                </SettingsSection>
            ) : null}
            <SettingsSection title={t("settings.bankEmails.landed.automatic")}>
                <View className="gap-1.5 pt-3">
                    <Body>{t("settings.bankEmails.landed.automaticBody")}</Body>
                    <Note>{t("settings.bankEmails.landed.byHand")}</Note>
                </View>
            </SettingsSection>
        </StepScreen>
    );
}

function OpenReview({ label }: { label: string }) {
    const router = useRouter();
    return <SectionLink label={label} onPress={() => router.push("/settings/integrations/emails/review")} />;
}

function Working({ guide, setup }: { guide: BankEmailGuide | null; setup: BankEmailOn }) {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const openGuide = useOpenGuide();
    const items = useMailItems(db);
    const waiting = useBankEmailReview(db).length > 0;
    const banks = [...new Set(useBankEmailSources().map((source) => source.bank))];
    return (
        <SettingsScreen>
            <AddressSection setup={setup} />
            {guide === null ? null : (
                <View className="pt-3">
                    <LinkRow
                        detail={
                            guide.step === 0 || isWatching(guide)
                                ? undefined
                                : t("settings.bankEmails.stepOf", {
                                      step: guide.step,
                                      total: GUIDE_STEPS[guide.service],
                                  })
                        }
                        icon="Mail01"
                        onPress={() => openGuide(guide)}
                        title={t("settings.bankEmails.resumeSetup")}
                        value={MAIL_NAMES[guide.service]}
                    />
                </View>
            )}
            <SyncRow />
            {banks.length > 0 ? (
                <SettingsSection title={t("settings.bankEmails.senders")}>
                    <View className="border-border flex-row flex-wrap gap-x-4 gap-y-2.5 border-b py-3">
                        {banks.map((bank) => (
                            <View className="flex-row items-center gap-2" key={bank}>
                                <BankNameMark name={bank} />
                                <Text className="text-foreground text-subtitle">{bank}</Text>
                            </View>
                        ))}
                    </View>
                </SettingsSection>
            ) : null}
            {items.length > 0 ? (
                <SettingsSection
                    accessory={waiting ? <OpenReview label={t("settings.bankEmails.toReview")} /> : undefined}
                    title={t("settings.bankEmails.recent")}
                >
                    <MailList db={db} items={items} />
                </SettingsSection>
            ) : null}
            <View className="flex-row items-center justify-between gap-4 pt-4">
                <TextLink
                    label={t("settings.bankEmails.guide")}
                    onPress={() => router.push("/settings/integrations/emails/forwarding")}
                />
                <TurnOffLink />
            </View>
        </SettingsScreen>
    );
}

function TurnOffFooter() {
    return (
        <View className="items-start pt-4">
            <TurnOffLink />
        </View>
    );
}

function TurnOffLink() {
    const t = useTranslation();
    const haptics = useHaptics();
    const [failure, setFailure] = useState<string | null>(null);
    const turnOff = useAtomAction(
        turnOffBankEmailCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailure(t("settings.bankEmails.failed"));
            },
            onSuccess: () => haptics("success"),
        },
        SILENT
    );
    const choice = (forget: boolean): AlertButton => ({
        onPress: () => {
            setFailure(null);
            turnOff({ forget });
        },
        style: "destructive",
        text: t(forget ? "settings.bankEmails.turnOff.forget" : "settings.bankEmails.turnOff.confirm"),
    });
    return (
        <View className="shrink items-end">
            <TextLink
                destructive
                label={t("settings.bankEmails.turnOff.action")}
                onPress={() =>
                    Alert.alert(t("settings.bankEmails.turnOff.title"), t("settings.bankEmails.turnOff.body"), [
                        { style: "cancel", text: t("common.cancel") },
                        choice(false),
                        choice(true),
                    ])
                }
            />
            <InlineFailure message={failure} />
        </View>
    );
}

function ProEnded() {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const openPaywall = useOpenPaywall();
    const items = useMailItems(db);
    return (
        <StepScreen
            action={{ label: t("settings.bankEmails.ended.renew"), onPress: () => openPaywall("bank_emails") }}
            link={useGetHelp()}
        >
            <StepHeading body={t("settings.bankEmails.ended.body")} title={t("settings.bankEmails.paused.title")} />
            <SettingsSection title={t("settings.bankEmails.ended.rule")}>
                <Body className="pt-3">{t("settings.bankEmails.ended.ruleBody")}</Body>
                <TextLink
                    label={t("settings.bankEmails.guide")}
                    onPress={() => router.push("/settings/integrations/emails/forwarding")}
                />
            </SettingsSection>
            {items.length > 0 ? (
                <SettingsSection title={t("settings.bankEmails.ended.before")}>
                    <MailList db={db} items={items} />
                </SettingsSection>
            ) : null}
            <TurnOffFooter />
        </StepScreen>
    );
}

function PausedByUser() {
    const t = useTranslation();
    const haptics = useHaptics();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const resume = useAtomAction(
        resumeBankEmailCommand,
        {
            onFailure: () => {
                haptics("error");
                setFailure(t("settings.bankEmails.failed"));
            },
            onSettled: () => setBusy(false),
            onSuccess: () => haptics("success"),
        },
        SILENT
    );
    return (
        <StepScreen
            action={{
                busy: busy ? t("settings.bankEmails.resuming") : null,
                label: t("settings.bankEmails.resume"),
                onPress: () => {
                    setBusy(true);
                    setFailure(null);
                    resume(undefined);
                },
            }}
            link={useGetHelp()}
        >
            <StepHeading body={t("settings.bankEmails.paused.body")} title={t("settings.bankEmails.paused.title")} />
            <View className="pt-4">
                <InlineFailure message={failure} />
            </View>
            <TurnOffFooter />
        </StepScreen>
    );
}

function DailyLimit({ setup }: { setup: BankEmailOn }) {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const items = useMailItems(db).filter((item) => item.kind !== "message");
    const waiting = useBankEmailReview(db).length > 0;
    return (
        <StepScreen
            action={{
                label: t(waiting ? "settings.bankEmails.toReview" : "settings.bankEmails.limit.view"),
                onPress: () => (waiting ? router.push("/settings/integrations/emails/review") : router.navigate("/")),
            }}
            link={useGetHelp()}
        >
            <StepHeading body={t("settings.bankEmails.limit.body")} title={t("settings.bankEmails.limit.title")} />
            <AddressSection setup={setup} />
            {items.length > 0 ? (
                <SettingsSection title={t("settings.bankEmails.recent")}>
                    <MailList db={db} items={items} />
                </SettingsSection>
            ) : null}
        </StepScreen>
    );
}
