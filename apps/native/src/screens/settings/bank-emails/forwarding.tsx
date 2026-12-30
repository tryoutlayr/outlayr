import { useRouter } from "expo-router";

import { LinkRow, SettingsSection } from "@/components/list/list-row";
import { MailService } from "@/domain/bank-email-guide";
import { useTranslation } from "@/i18n/context";

import { withAddress } from "./gate";
import { EnvelopeMark, MAIL_NAMES, MailMark, Note, StepHeading, StepScreen, useGetHelp } from "./parts";

export const BankEmailForwarding = withAddress(() => {
    const t = useTranslation();
    const router = useRouter();
    const help = useGetHelp();
    return (
        <StepScreen
            link={{
                label: t("settings.bankEmails.onComputer"),
                onPress: () => router.push("/settings/integrations/emails/computer"),
            }}
        >
            <StepHeading
                body={t("settings.bankEmails.forwarding.body")}
                title={t("settings.bankEmails.landed.automatic")}
            />
            <SettingsSection title={t("settings.bankEmails.forwarding.where")}>
                {MailService.literals.map((service) => (
                    <LinkRow
                        key={service}
                        leading={<MailMark service={service} />}
                        onPress={() =>
                            router.push({ params: { service }, pathname: "/settings/integrations/emails/senders" })
                        }
                        title={MAIL_NAMES[service]}
                    />
                ))}
                <LinkRow
                    leading={<EnvelopeMark />}
                    onPress={help.onPress}
                    title={t("settings.bankEmails.forwarding.other")}
                    value={help.label}
                />
            </SettingsSection>
            <Note className="pt-5">{t("settings.bankEmails.website")}</Note>
            <Note className="pt-3">{t("settings.bankEmails.onlyNew")}</Note>
        </StepScreen>
    );
});
