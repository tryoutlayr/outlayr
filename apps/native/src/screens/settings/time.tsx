import { BUDGET_TYPE, periodEnd, startOfPeriod } from "@outlayr/money/budget-window";
import { addDays } from "@outlayr/money/calendar";
import type { CalendarSettings } from "@outlayr/money/calendar";
import { zoneChoices } from "@outlayr/money/zone-choices";
import { useCalendars } from "expo-localization";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { MonthRow } from "@/components/settings/month-day-grid";
import { SegmentedRow } from "@/components/settings/segmented-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { WEEKDAY_OPTIONS } from "@/data/settings-core";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { activeProfileId } from "@/lib/active-profile";
import { useJoinedProfiles } from "@/lib/joined-profiles";
import { setBoolSettingCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const CLOCK_OPTIONS: readonly { label: TranslationKey; value: number }[] = [
    { label: "clock.twelveHour", value: 0 },
    { label: "clock.twentyFourHour", value: 1 },
];

const NO_BREAK_SPACE = " ";
const MINUS = "\u2212";

function compactOffset(minutes: number): string {
    const sign = minutes < 0 ? MINUS : "+";
    const total = Math.abs(minutes);
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    return `UTC${sign}${hours}${rest === 0 ? "" : `:${String(rest).padStart(2, "0")}`}`;
}

function currentRangeLabel(type: number, calendar: CalendarSettings, language: Language) {
    const start = startOfPeriod(new Date(), type, calendar);
    const last = addDays(periodEnd(start, type), -1);
    const unbroken = (date: Date) => formatSentenceDate(date, language).replaceAll(" ", NO_BREAK_SPACE);
    return `${unbroken(start)}${NO_BREAK_SPACE}– ${unbroken(last)}`;
}

export function TimeFrames() {
    const db = useDatabase();
    const router = useRouter();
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
    const zoneId = useLedgerZone(db).timeZone ?? phoneZone ?? "UTC";
    const zoneChoicesNow = zoneChoices(nowMs, [zoneId]);
    const zoneChoice =
        zoneChoicesNow.find((choice) => choice.id === zoneId) ?? zoneChoicesNow.find((choice) => choice.id === "UTC");
    const zoneValue =
        zoneChoice === undefined ? undefined : `${zoneChoice.city}, ${compactOffset(zoneChoice.offsetMinutes)}`;
    const joinedProfiles = useJoinedProfiles();
    const active = activeProfileId();
    const joined = active !== undefined && joinedProfiles.some(({ profileId }) => profileId === active);

    return (
        <AreaPage
            area="ledger"
            header={
                <AreaCentered
                    caption={currentRangeLabel(BUDGET_TYPE.week, { firstDayOfMonth, firstWeekday }, language)}
                />
            }
            title={t("nav.settings.time")}
        >
            <SettingsCard title={t("settings.time.startsSection")}>
                <SegmentedRow
                    icon="Calendar01"
                    onChange={(next) => {
                        setNumberSetting({ db, key: "firstWeekday", value: next });
                    }}
                    options={WEEKDAY_OPTIONS.map((option) => ({
                        label: t(option.label),
                        note: t("settings.time.weekNote", {
                            range: currentRangeLabel(
                                BUDGET_TYPE.week,
                                { firstDayOfMonth, firstWeekday: option.value },
                                language
                            ),
                        }),
                        value: option.value,
                    }))}
                    title={t("settings.time.week")}
                    value={firstWeekday}
                />
                <MonthRow
                    icon="Calendar03"
                    note={t("settings.time.monthNote", {
                        range: currentRangeLabel(BUDGET_TYPE.month, { firstDayOfMonth, firstWeekday }, language),
                    })}
                    onChange={(next) => {
                        setNumberSetting({ db, key: "firstDayOfMonth", value: next });
                    }}
                    title={t("settings.time.month")}
                    value={firstDayOfMonth}
                />
            </SettingsCard>
            <SettingsCard title={t("settings.time.zoneSection")}>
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
                        title={t("settings.time.home")}
                        value={zoneValue}
                    />
                </View>
            </SettingsCard>
            <SettingsCard title={t("settings.time.formatSection")}>
                <SegmentedRow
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
