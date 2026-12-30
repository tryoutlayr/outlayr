import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { InlineFailure } from "@/components/form/inline-failure";
import { SettingsSection } from "@/components/list/list-row";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import type { BankEmailMessage } from "@/domain/bank-email";
import { syncedWhen } from "@/domain/review-queue";
import { useBankMail } from "@/hooks/use-bank-emails";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { decideBankEmailSenderCommand } from "@/state/bank-email-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { withAddress } from "./gate";
import { Body, EnvelopeMark, LoadingStep, Note, StepHeading, StepScreen } from "./parts";

function useMessage() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const mail = useBankMail();
    return { ...mail, message: mail.recent.find((message) => message.id === id) ?? null };
}

function SenderLine({ message }: { message: BankEmailMessage }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    return (
        <View className="border-border flex-row items-center gap-3 border-b py-3">
            <EnvelopeMark />
            <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-foreground text-body">
                    {message.sender ?? t("settings.bankEmails.unknownSender")}
                </Text>
                <Text className="text-muted text-footnote">
                    {syncedWhen(message.receivedAt, useNow(), use24Hour, language)}
                </Text>
            </View>
        </View>
    );
}

export const BankEmailSender = withAddress(() => {
    const t = useTranslation();
    const router = useRouter();
    const haptics = useHaptics();
    const { message, senders } = useMessage();
    const [busy, setBusy] = useState<"allow" | "block" | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const known = senders.find((sender) => sender.sender === message?.sender) ?? null;
    const fail = () => {
        haptics("error");
        setFailure(t("settings.bankEmails.failed"));
    };
    const decide = useAtomAction(
        decideBankEmailSenderCommand,
        {
            onFailure: fail,
            onSettled: () => setBusy(null),
            onSuccess: ({ kind }) => {
                if (kind === "notFound") {
                    fail();
                    return;
                }
                haptics("success");
                router.back();
            },
        },
        SILENT
    );
    if (message === null || known === null) {
        return <LoadingStep />;
    }
    const answer = (decision: "allow" | "block") => () => {
        if (busy === null) {
            setBusy(decision);
            setFailure(null);
            decide({ decision, senderId: known.id });
        }
    };
    return (
        <StepScreen
            action={{
                busy: busy === "allow" ? t("settings.bankEmails.sender.allowing") : null,
                disabled: busy !== null,
                label: t("settings.bankEmails.sender.allow"),
                onPress: answer("allow"),
            }}
            link={{ label: t("settings.bankEmails.sender.block"), onPress: answer("block") }}
        >
            <StepHeading body={t("settings.bankEmails.sender.body")} title={t("settings.bankEmails.sender.title")} />
            <SettingsSection title={t("settings.bankEmails.sender.from")}>
                <SenderLine message={message} />
            </SettingsSection>
            <Body className="pt-5">{t("settings.bankEmails.sender.only")}</Body>
            <Note className="pt-3 pb-3">{t("settings.bankEmails.sender.unsure")}</Note>
            <InlineFailure message={failure} />
        </StepScreen>
    );
});

export const BankEmailUnverified = withAddress(() => {
    const t = useTranslation();
    const router = useRouter();
    const { message } = useMessage();
    if (message === null) {
        return <LoadingStep />;
    }
    return (
        <StepScreen action={{ label: t("settings.bankEmails.unverified.back"), onPress: () => router.back() }}>
            <StepHeading
                body={t("settings.bankEmails.unverified.body")}
                title={t("settings.bankEmails.unverified.title")}
            />
            <SettingsSection title={t("settings.bankEmails.unverified.section")}>
                <SenderLine message={message} />
            </SettingsSection>
            <Body className="pt-5">{t("settings.bankEmails.unverified.check")}</Body>
        </StepScreen>
    );
});
