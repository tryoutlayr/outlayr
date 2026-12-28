import { useRouter } from "expo-router";
import { View } from "react-native";

import { SettingsSection } from "@/components/list/list-row";
import { useDatabase } from "@/contexts/local-data-context";
import { GUIDE_STEPS, isWatching } from "@/domain/bank-email-guide";
import type { BankEmailGuide } from "@/domain/bank-email-guide";
import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";

import { useGuide } from "./guide-place";
import { CopyField, MAIL_NAMES, NumberedRow, StepHeading, StepScreen, useGetHelp } from "./parts";

function savedPlace(t: TranslateFn, guide: BankEmailGuide | null): string {
    if (guide === null) {
        return t("settings.bankEmails.computer.fresh");
    }
    const service = MAIL_NAMES[guide.service];
    return guide.step === 0 || isWatching(guide)
        ? t("settings.bankEmails.computer.saved", { service })
        : t("settings.bankEmails.computer.savedStep", { service, step: guide.step, total: GUIDE_STEPS[guide.service] });
}

export function BankEmailComputer() {
    const t = useTranslation();
    const router = useRouter();
    const setup = useBankEmailSetup();
    const { guide } = useGuide(useDatabase());
    return (
        <StepScreen
            action={{ label: t("settings.bankEmails.computer.stay"), onPress: () => router.back() }}
            link={useGetHelp()}
        >
            <StepHeading body={savedPlace(t, guide)} title={t("settings.bankEmails.computer.title")} />
            <SettingsSection title={t("settings.bankEmails.computer.section")}>
                <NumberedRow index={1}>{t("settings.bankEmails.computer.one")}</NumberedRow>
                <NumberedRow index={2}>{t("settings.bankEmails.computer.two")}</NumberedRow>
                <NumberedRow index={3}>
                    {t(
                        guide === null
                            ? "settings.bankEmails.computer.threeFresh"
                            : "settings.bankEmails.computer.three"
                    )}
                </NumberedRow>
            </SettingsSection>
            {setup.kind === "on" ? (
                <SettingsSection title={t("settings.bankEmails.address")}>
                    <View className="pt-3">
                        <CopyField label={t("settings.bankEmails.address")} value={setup.address} />
                    </View>
                </SettingsSection>
            ) : null}
        </StepScreen>
    );
}
