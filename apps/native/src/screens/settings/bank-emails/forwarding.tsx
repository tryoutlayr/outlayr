import { LinkRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { LogoStack } from "@/components/settings/logo-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { MailService } from "@/domain/bank-email-guide";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { withAddress } from "./gate";
import { MAIL_NAMES, MailLogo, Note, StepScreen, useGetHelp } from "./parts";

const STACKED = 30;

export const BankEmailForwarding = withAddress(() => {
    const t = useTranslation();
    const router = usePageRouter();
    const help = useGetHelp();
    return (
        <StepScreen
            action={{
                label: t("settings.bankEmails.onComputer"),
                onPress: () => router.push("/settings/integrations/emails/computer"),
            }}
            header={
                <AreaPicture
                    art={
                        <LogoStack
                            logos={MailService.literals.map((service) => ({
                                id: service,
                                logo: <MailLogo service={service} size={STACKED} />,
                            }))}
                            size={STACKED}
                        />
                    }
                    caption={t("settings.bankEmails.forwarding.body")}
                    title={t("settings.bankEmails.landed.automatic")}
                />
            }
            title={t("settings.bankEmails.nav.forwarding")}
        >
            <SettingsCard title={t("settings.bankEmails.forwarding.where")}>
                {MailService.literals.map((service) => (
                    <LinkRow
                        key={service}
                        leading={<MailLogo service={service} size={CONNECTION_ROW_LOGO} />}
                        onPress={() =>
                            router.push({ params: { service }, pathname: "/settings/integrations/emails/senders" })
                        }
                        title={MAIL_NAMES[service]}
                    />
                ))}
                <LinkRow onPress={help.onPress} title={t("settings.bankEmails.forwarding.other")} value={help.label} />
            </SettingsCard>
            <Note>{t("settings.bankEmails.website")}</Note>
            <Note>{t("settings.bankEmails.onlyNew")}</Note>
        </StepScreen>
    );
});
