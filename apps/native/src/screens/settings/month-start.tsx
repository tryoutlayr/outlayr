import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { View } from "react-native";

import { ContentSheet } from "@/components/content-sheet";
import { MonthDayGrid } from "@/components/settings/month-day-grid";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { formatDayRange } from "@/domain/dates";
import { currentPeriod } from "@/domain/period-range";
import { useLanguage, useTranslation } from "@/i18n/context";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** Stays open after a pick, so the line under the days can say what it did to this month. */
export function MonthStart() {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const setNumberSetting = useAtomAction(setNumberSettingCommand);
    const { state: settings } = useAppSettings();
    const firstDayOfMonth = settings.get("firstDayOfMonth");
    const calendar = { firstDayOfMonth, firstWeekday: settings.get("firstWeekday") };
    const zone = useLedgerZone(db);
    const { last, start } = currentPeriod(useNow(), BUDGET_TYPE.month, calendar, zone);
    const range = formatDayRange(start, last, language, zone);
    return (
        <ContentSheet title={t("settings.time.month")}>
            {/* iOS blurs what starts right under the sheet's title. */}
            <View className="ios:pt-5">
                <SettingsCard
                    footer={t("settings.time.monthNote", {
                        range: `${range.charAt(0).toLowerCase()}${range.slice(1)}`,
                    })}
                >
                    <View className="py-2">
                        <MonthDayGrid
                            onChange={(next) => {
                                setNumberSetting({ db, key: "firstDayOfMonth", value: next });
                            }}
                            value={firstDayOfMonth}
                        />
                    </View>
                </SettingsCard>
            </View>
        </ContentSheet>
    );
}
