import { ChoiceRow } from "@/components/list/list-row";
import { AppIconPreview, PRIMARY_ICON } from "@/components/settings/app-icon-preview";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { APP_ICONS, appIconChoice, defaultRowDetail } from "@/domain/app-icons";
import type { AppIconSection, OfferedAppIcon } from "@/domain/app-icons";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { alternateIconsSupported } from "@/lib/app-icon";

import { useAppIconChoice } from "./use-app-icon-choice";

const SECTIONS: readonly AppIconSection[] = ["mark", "ori", "objects"];

const SECTION_TITLES = {
    mark: "settings.appIcon.sectionMark",
    objects: "settings.appIcon.sectionObjects",
    ori: "settings.appIcon.sectionOri",
} as const satisfies Record<AppIconSection, TranslationKey>;

const detailOf = (icon: OfferedAppIcon) => (icon.slug === "default" ? defaultRowDetail(PRIMARY_ICON) : icon.detail);

export function AppIcon() {
    const t = useTranslation();
    const { active, choose } = useAppIconChoice();
    const chosen = appIconChoice(active);

    return (
        <AreaPage
            area="appearance"
            header={
                <AreaCentered caption={t(detailOf(chosen))} title={t(chosen.label)}>
                    <AppIconPreview size={56} slug={chosen.slug} />
                </AreaCentered>
            }
            title={t("nav.settings.appIcon")}
        >
            {alternateIconsSupported ? (
                SECTIONS.map((section, index) => (
                    <SettingsCard
                        footer={index === SECTIONS.length - 1 ? t("settings.appIcon.alertNote") : undefined}
                        key={section}
                        title={t(SECTION_TITLES[section])}
                    >
                        {APP_ICONS.filter((icon) => icon.section === section).map((icon) => (
                            <ChoiceRow
                                detail={t(detailOf(icon))}
                                key={icon.slug}
                                label={t(icon.label)}
                                leading={<AppIconPreview size={40} slug={icon.slug} />}
                                onPress={() => choose(icon.name)}
                                selected={active === icon.name}
                            />
                        ))}
                    </SettingsCard>
                ))
            ) : (
                <SettingsCard footer={t("settings.appIcon.unsupported")} title={t("settings.appIcon.section")}>
                    {null}
                </SettingsCard>
            )}
        </AreaPage>
    );
}
