import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { InlineFailure } from "@/components/form/inline-failure";
import { AreaPicture } from "@/components/settings/area-header";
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
import { CardText, LoadingStep, Note, StepScreen, TopCard } from "./parts";

function useMessage() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const mail = useBankMail();
    return { ...mail, message: mail.recent.find((message) => message.id === id) ?? null };
}

/** Who wrote and when, on the coloured top. */
function SenderCard({ label, message }: { label: string; message: BankEmailMessage }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    return (
        <TopCard label={label}>
            <CardText
                detail={syncedWhen(message.receivedAt, useNow(), use24Hour, language)}
                title={message.sender ?? t("settings.bankEmails.unknownSender")}
            />
        </TopCard>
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
            header={
                <>
                    <AreaPicture
                        caption={t("settings.bankEmails.sender.body")}
                        title={t("settings.bankEmails.sender.title")}
                    />
                    <SenderCard label={t("settings.bankEmails.sender.from")} message={message} />
                </>
            }
            link={{ label: t("settings.bankEmails.sender.block"), onPress: answer("block") }}
            title={t("settings.bankEmails.nav.sender")}
        >
            <Note strong>{t("settings.bankEmails.sender.only")}</Note>
            <Note>{t("settings.bankEmails.sender.unsure")}</Note>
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
        <StepScreen
            action={{ label: t("settings.bankEmails.unverified.back"), onPress: () => router.back() }}
            header={
                <>
                    <AreaPicture
                        caption={t("settings.bankEmails.unverified.body")}
                        title={t("settings.bankEmails.unverified.title")}
                    />
                    <SenderCard label={t("settings.bankEmails.unverified.section")} message={message} />
                </>
            }
        >
            <Note strong>{t("settings.bankEmails.unverified.check")}</Note>
        </StepScreen>
    );
});
