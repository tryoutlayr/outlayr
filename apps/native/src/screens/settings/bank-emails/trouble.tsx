import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";

import { SettingsSection } from "@/components/list/list-row";
import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";

import { CopyField, Note, NumberedRow, StepHeading, StepScreen, useGetHelp } from "./parts";

export function BankEmailTrouble() {
    const t = useTranslation();
    const router = useRouter();
    const setup = useBankEmailSetup();
    const topic = useLocalSearchParams<{ topic?: string }>().topic === "google" ? "google" : "arrived";
    return (
        <StepScreen
            action={{ label: t("settings.bankEmails.trouble.back"), onPress: () => router.back() }}
            link={useGetHelp()}
        >
            <StepHeading
                body={t(`settings.bankEmails.trouble.${topic}.body`)}
                title={t(`settings.bankEmails.trouble.${topic}.title`)}
            />
            {setup.kind === "on" ? (
                <View className="pt-4">
                    <CopyField label={t("settings.bankEmails.address")} value={setup.address} />
                </View>
            ) : null}
            <SettingsSection title={t(`settings.bankEmails.trouble.${topic}.section`)}>
                <NumberedRow index={1}>{t(`settings.bankEmails.trouble.${topic}.one`)}</NumberedRow>
                <NumberedRow index={2}>{t(`settings.bankEmails.trouble.${topic}.two`)}</NumberedRow>
                <NumberedRow index={3}>{t(`settings.bankEmails.trouble.${topic}.three`)}</NumberedRow>
            </SettingsSection>
            <Note className="pt-5">
                {t(topic === "google" ? "settings.bankEmails.gmail.keepOff" : "settings.bankEmails.trouble.duplicates")}
            </Note>
        </StepScreen>
    );
}
