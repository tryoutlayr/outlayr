import { AreaPicture } from "@/components/settings/area-header";
import { SettingsCard } from "@/components/settings/settings-card";
import { StepList } from "@/components/settings/step-list";
import { GUIDE_STEPS, isWatching } from "@/domain/bank-email-guide";
import type { BankEmailGuide } from "@/domain/bank-email-guide";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { withAddress } from "./gate";
import { useGuide } from "./guide-place";
import { CopyCard, MAIL_NAMES, MailLogo, StepScreen, useGetHelp } from "./parts";

function savedPlace(t: TranslateFn, guide: BankEmailGuide | null): string {
    if (guide === null) {
        return t("settings.bankEmails.computer.fresh");
    }
    const service = MAIL_NAMES[guide.service];
    return guide.step === 0 || isWatching(guide)
        ? t("settings.bankEmails.computer.saved", { service })
        : t("settings.bankEmails.computer.savedStep", { service, step: guide.step, total: GUIDE_STEPS[guide.service] });
}

export const BankEmailComputer = withAddress(({ setup }) => {
    const t = useTranslation();
    const router = usePageRouter();
    const { guide } = useGuide();
    return (
        <StepScreen
            action={{ label: t("settings.bankEmails.computer.stay"), onPress: () => router.back() }}
            header={
                <AreaPicture
                    art={guide === null ? undefined : <MailLogo service={guide.service} />}
                    caption={savedPlace(t, guide)}
                    title={t("settings.bankEmails.computer.title")}
                />
            }
            link={useGetHelp()}
            title={t("settings.bankEmails.nav.computer")}
        >
            <SettingsCard title={t("settings.bankEmails.computer.section")}>
                <StepList
                    steps={[
                        t("settings.bankEmails.computer.one"),
                        t("settings.bankEmails.computer.two"),
                        t(
                            guide === null
                                ? "settings.bankEmails.computer.threeFresh"
                                : "settings.bankEmails.computer.three"
                        ),
                    ]}
                />
            </SettingsCard>
            <CopyCard label={t("settings.bankEmails.address")} value={setup.address} />
        </StepScreen>
    );
});
