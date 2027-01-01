import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { zoneChoices } from "@outlayr/money/zone-choices";
import { useCalendars } from "expo-localization";
import { View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SegmentedRow } from "@/components/settings/segmented-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { WEEKDAY_OPTIONS } from "@/data/settings-core";
import { useNow } from "@/data/use-now";
import { formatDayRange } from "@/domain/dates";
import { currentPeriod } from "@/domain/period-range";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";
import { useJoinedProfiles } from "@/lib/joined-profiles";
import { usePageRouter } from "@/navigation/page-router";
import { WeekStrip } from "@/screens/settings/week-strip";
import { setBoolSettingCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const CLOCK_OPTIONS: readonly { label: TranslationKey; value: number }[] = [
    { label: "clock.twelveHour", value: 0 },
    { label: "clock.twentyFourHour", value: 1 },
];

const MINUS = "\u2212";

function compactOffset(minutes: number): string {
    const sign = minutes < 0 ? MINUS : "+";
    const total = Math.abs(minutes);
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    return `UTC${sign}${hours}${rest === 0 ? "" : `:${String(rest).padStart(2, "0")}`}`;
}

export function TimeFrames() {
    const db = useDatabase();
    const router = usePageRouter();
    const setBoolSetting = useAtomAction(setBoolSettingCommand);
    const setNumberSetting = useAtomAction(setNumberSettingCommand);
    const t = useTranslation();
    const { language } = useLanguage();
    const { state: settings } = useAppSettings();
    const firstWeekday = settings.get("firstWeekday");
    const firstDayOfMonth = settings.get("firstDayOfMonth");
    // Displayed and overridden here; the device's convention is seeded at the root.
    const { use24Hour: use24HourClock } = useDisplaySettings().state;
    const nowMs = useNow();
    const phoneZone = useCalendars()[0]?.timeZone ?? null;
    const ledgerZone = useLedgerZone(db);
    const week = currentPeriod(nowMs, BUDGET_TYPE.week, { firstDayOfMonth, firstWeekday }, ledgerZone);
    const zoneId = ledgerZone.timeZone ?? phoneZone ?? "UTC";
    const zoneChoicesNow = zoneChoices(nowMs, [zoneId]);
    const zoneChoice =
        zoneChoicesNow.find((choice) => choice.id === zoneId) ?? zoneChoicesNow.find((choice) => choice.id === "UTC");
    const joinedProfiles = useJoinedProfiles();
    const active = activeProfileId();
    const joined = active !== undefined && joinedProfiles.some(({ profileId }) => profileId === active);
    // Whoever can change the zone sees its clock on the page the row opens.
    const zoneValue =
        joined && zoneChoice ? `${zoneChoice.city}, ${compactOffset(zoneChoice.offsetMinutes)}` : zoneChoice?.city;

    return (
        <AreaPage
            area="ledger"
            header={
                <AreaCentered caption={formatDayRange(week.start, week.last, language, ledgerZone)}>
                    <WeekStrip nowMs={nowMs} start={week.start} zone={ledgerZone} />
                </AreaCentered>
            }
            title={t("nav.settings.time")}
        >
            <SettingsCard>
                <SegmentedRow
                    icon="Calendar01"
                    onChange={(next) => {
                        setNumberSetting({ db, key: "firstWeekday", value: next });
                    }}
                    options={WEEKDAY_OPTIONS.map((option) => ({ label: t(option.label), value: option.value }))}
                    title={t("settings.time.week")}
                    value={firstWeekday}
                />
                <View collapsable={false} testID="month-start">
                    <LinkRow
                        divider={false}
                        icon="Calendar03"
                        onPress={() => {
                            router.push("/settings/month-start");
                        }}
                        title={t("settings.time.month")}
                        value={t("accounts.field.day", { day: firstDayOfMonth })}
                    />
                </View>
            </SettingsCard>
            <SettingsCard>
                <View collapsable={false} testID="home-time-zone">
                    <LinkRow
                        detail={joined ? t("settings.time.homeOwner") : t("settings.time.homeSubtitle")}
                        icon="Globe"
                        onPress={
                            joined
                                ? undefined
                                : () => {
                                      router.push("/settings/time-zone");
                                  }
                        }
                        title={t("settings.time.zoneSection")}
                        value={zoneValue}
                    />
                </View>
                <SegmentedRow
                    divider={false}
                    icon="Clock01"
                    onChange={(next) => {
                        setBoolSetting({ db, key: "use24HourClock", value: next === 1 });
                    }}
                    options={CLOCK_OPTIONS.map((option) => ({
                        label: t(option.label),
                        note: t("clock.deviceNote"),
                        value: option.value,
                    }))}
                    title={t("clock.section")}
                    value={use24HourClock ? 1 : 0}
                />
            </SettingsCard>
        </AreaPage>
    );
}
