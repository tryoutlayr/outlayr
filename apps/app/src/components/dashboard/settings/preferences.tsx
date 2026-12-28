import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { chooseConsent, readConsent, subscribeConsent } from "@outlayr/shared/analytics";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useId, useState, useSyncExternalStore } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { SiteLink } from "@/components/site-link";
import { flowMotion } from "@/components/ui/flow-motion";
import { Select, SelectContent, SelectIcon, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DASHBOARD_LOCALES, chooseDashboardLocale } from "@/lib/dashboard-locale";
import { metaFlag, useMeta } from "@/lib/ledger-settings";

import { SuggestDialog } from "./about/suggest";
import { useAiConsentSwitch } from "./bank-emails/withdraw";
import { instantStatusText, useInstantSetting } from "./instant-save";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import {
    AccentRow,
    AnimatedChartsRow,
    IncomeTrackingRow,
    InstallmentsByMonthRow,
    ShowCentsRow,
    ThemeRow,
} from "./quick-controls";
import { SETTING_FIELD_IDS } from "./registry";

const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const STACK = "flex min-w-0 flex-col gap-6 max-sm:gap-5";
const LINK_ROW =
    "border-app-rule hover:bg-app-hover focus-visible:bg-app-hover focus-visible:ring-app-tint/25 text-app-body text-app-ink flex min-h-11 w-full items-center gap-3 py-2 text-left font-medium outline-none focus-visible:ring-2";

export function Preferences() {
    const copy = useIntlayer("dashboard-settings");
    return (
        <div className={PAGE} ref={flowMotion}>
            <SectionHead title={copy.sections.preferences} />
            <div className="grid min-w-0 gap-6 @3xl:grid-cols-2 @3xl:gap-8">
                <div className={STACK} ref={flowMotion}>
                    <MoneySection />
                    <AppearanceSection />
                    <UpcomingSection />
                </div>
                <div className={STACK} ref={flowMotion}>
                    <PrivacySection />
                    <HelpSection />
                </div>
            </div>
        </div>
    );
}

function MoneySection() {
    const { money: copy } = useIntlayer("dashboard-settings");
    return (
        <SettingsSection title={copy.title}>
            <ShowCentsRow />
            <IncomeTrackingRow />
            <InstallmentsByMonthRow />
        </SettingsSection>
    );
}

function AppearanceSection() {
    const { appearance: copy } = useIntlayer("dashboard-settings");
    return (
        <SettingsSection title={copy.title}>
            <ThemeRow />
            <AccentRow />
            <AnimatedChartsRow />
        </SettingsSection>
    );
}

function UpcomingSection() {
    const full = useIntlayer("dashboard-settings");
    const copy = full.upcoming;
    const meta = useMeta();
    const show = useInstantSetting("showUpcoming", String(metaFlag(meta, "showUpcoming", true)), (value) =>
        value === "true"
            ? { showUpcoming: "true", showUpcomingSoon: String(metaFlag(meta, "showUpcomingSoon", false)) }
            : { showUpcoming: "false", showUpcomingSoon: "false" }
    );
    const soon = useInstantSetting("showUpcomingSoon", String(metaFlag(meta, "showUpcomingSoon", false)));
    const shown = show.value === "true";
    return (
        <SettingsSection title={copy.title}>
            <SettingRow
                field={SETTING_FIELD_IDS.preferencesUpcomingShow}
                hint={copy.showHint}
                label={copy.show}
                restoring={show.restoring}
                status={instantStatusText(show.status, full.frame.saving.value, full.frame.saved.value)}
            >
                <Switch
                    aria-label={copy.show.value}
                    checked={shown}
                    data-setting-control=""
                    onCheckedChange={(next) => show.set(String(next))}
                />
            </SettingRow>
            {shown ? (
                <SettingRow
                    field={SETTING_FIELD_IDS.preferencesUpcomingSoon}
                    label={copy.soon}
                    restoring={soon.restoring}
                    status={instantStatusText(soon.status, full.frame.saving.value, full.frame.saved.value)}
                >
                    <Switch
                        aria-label={copy.soon.value}
                        checked={soon.value === "true"}
                        data-setting-control=""
                        onCheckedChange={(next) => soon.set(String(next))}
                    />
                </SettingRow>
            ) : null}
        </SettingsSection>
    );
}

function PrivacySection() {
    const full = useIntlayer("dashboard-settings");
    const copy = full.privacy;
    const meta = useMeta();
    const consent = useSyncExternalStore(subscribeConsent, readConsent, () => null);
    const ai = useAiConsentSwitch();
    const smartFill = useInstantSetting("aiEnrichment", String(metaFlag(meta, "aiEnrichment", true)));
    return (
        <SettingsSection title={copy.title}>
            <SettingRow field={SETTING_FIELD_IDS.preferencesAnalytics} label={copy.analytics}>
                <Switch
                    aria-label={copy.analytics.value}
                    checked={consent === "granted"}
                    data-setting-control=""
                    onCheckedChange={chooseConsent}
                />
            </SettingRow>
            <SettingRow
                field={SETTING_FIELD_IDS.preferencesSmartFill}
                hint={copy.smartFillHint}
                label={copy.smartFill}
                restoring={smartFill.restoring}
                status={instantStatusText(smartFill.status, full.frame.saving.value, full.frame.saved.value)}
            >
                <Switch
                    aria-label={copy.smartFill.value}
                    checked={smartFill.value === "true"}
                    data-setting-control=""
                    onCheckedChange={(next) => smartFill.set(String(next))}
                />
            </SettingRow>
            <SettingRow
                field={SETTING_FIELD_IDS.preferencesSendToAi}
                hint={
                    <>
                        {copy.sendToAiHint}
                        {ai.hint ? <span className="mt-1 block">{ai.hint}</span> : null}
                    </>
                }
                label={copy.sendToAi}
            >
                <Switch
                    aria-label={copy.sendToAi.value}
                    checked={ai.on}
                    data-setting-control=""
                    onCheckedChange={ai.choose}
                />
            </SettingRow>
        </SettingsSection>
    );
}

function LanguageRow() {
    const { language } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const id = useId();
    return (
        <SettingRow field={SETTING_FIELD_IDS.preferencesLanguage} label={language} labelFor={id}>
            <div className="max-w-full min-w-0" data-setting-control="">
                <Select
                    variant="spacious"
                    onValueChange={(next) => {
                        const picked = DASHBOARD_LOCALES.find((each) => each === next);
                        if (picked) {
                            chooseDashboardLocale(picked);
                        }
                    }}
                    value={locale}
                >
                    <SelectTrigger
                        className="min-h-app-control h-auto w-52 max-w-full min-w-40 py-1.5 text-left whitespace-normal"
                        id={id}
                    >
                        <span className="min-w-0 flex-1 wrap-anywhere">{LANGUAGES[locale].name}</span>
                        <SelectIcon />
                    </SelectTrigger>
                    <SelectContent align="end" className="max-w-[calc(100vw-2rem)] min-w-52">
                        {DASHBOARD_LOCALES.map((value) => (
                            <SelectItem key={value} label={LANGUAGES[value].name} value={value}>
                                <span lang={LANGUAGES[value].lang}>{LANGUAGES[value].name}</span>
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
        </SettingRow>
    );
}

function HelpSection() {
    const { help: copy } = useIntlayer("dashboard-settings");
    const about = useIntlayer("dashboard-about");
    const [suggesting, setSuggesting] = useState(false);
    return (
        <>
            <SettingsSection title={copy.title}>
                <LanguageRow />
                <div className="border-app-rule border-b" data-setting-field={SETTING_FIELD_IDS.preferencesHelp}>
                    <SiteLink
                        className={LINK_ROW}
                        data-setting-control=""
                        rel="noreferrer"
                        target="_blank"
                        to="/support"
                    >
                        <span className="min-w-0 flex-1 wrap-anywhere">{copy.contact}</span>
                        <HugeiconsIcon className="text-app-muted size-4 shrink-0" icon={ArrowUpRight01Icon} />
                    </SiteLink>
                </div>
                <div data-setting-field={SETTING_FIELD_IDS.preferencesSuggest}>
                    <button
                        className={LINK_ROW}
                        data-setting-control=""
                        onClick={() => setSuggesting(true)}
                        type="button"
                    >
                        <span className="min-w-0 flex-1 wrap-anywhere">{about.suggest}</span>
                        <HugeiconsIcon className="text-app-muted size-4 shrink-0" icon={ArrowRight01Icon} />
                    </button>
                </div>
            </SettingsSection>
            <SuggestDialog onClose={() => setSuggesting(false)} open={suggesting} />
        </>
    );
}
