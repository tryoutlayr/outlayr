import { useLocalSearchParams } from "expo-router";

import { AreaPicture } from "@/components/settings/area-header";
import { SettingsCard } from "@/components/settings/settings-card";
import { StepList } from "@/components/settings/step-list";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { withAddress } from "./gate";
import { CopyCard, MailLogo, StepScreen, useGetHelp } from "./parts";

export const BankEmailTrouble = withAddress(({ setup }) => {
    const t = useTranslation();
    const router = usePageRouter();
    const topic = useLocalSearchParams<{ topic?: string }>().topic === "google" ? "google" : "arrived";
    return (
        <StepScreen
            action={{ label: t("settings.bankEmails.trouble.back"), onPress: () => router.back() }}
            header={
                <AreaPicture
                    art={topic === "google" ? <MailLogo service="gmail" /> : undefined}
                    caption={t(`settings.bankEmails.trouble.${topic}.body`)}
                    title={t(`settings.bankEmails.trouble.${topic}.title`)}
                />
            }
            link={useGetHelp()}
            title={t("settings.bankEmails.nav.trouble")}
        >
            <CopyCard label={t("settings.bankEmails.address")} value={setup.address} />
            <SettingsCard
                footer={t(
                    topic === "google" ? "settings.bankEmails.gmail.keepOff" : "settings.bankEmails.trouble.duplicates"
                )}
                title={t(`settings.bankEmails.trouble.${topic}.section`)}
            >
                <StepList
                    steps={[
                        t(`settings.bankEmails.trouble.${topic}.one`),
                        t(`settings.bankEmails.trouble.${topic}.two`),
                        t(`settings.bankEmails.trouble.${topic}.three`),
                    ]}
                />
            </SettingsCard>
        </StepScreen>
    );
});
