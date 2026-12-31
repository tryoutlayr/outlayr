import { useRouter } from "expo-router";

import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { shownHiddenLabel, WEEKDAY_OPTIONS } from "@/data/settings-core";
import { useCategoryCount } from "@/data/settings-counts";
import { BALANCES_ACCOUNTS } from "@/domain/balances";
import { useTranslation } from "@/i18n/context";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function LogSettings() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const setBool = useAtomAction(setBoolSettingCommand);
    const accountCount = useBankAccounts(db).length;
    const categoryCount = useCategoryCount(db);
    const { state: settings } = useAppSettings();
    const firstWeekday = settings.get("firstWeekday");
    const weekdayOption = WEEKDAY_OPTIONS.find((option) => option.value === firstWeekday);
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage {...scroll} area="ledger" title={t("settings.section.ledger")}>
                    <SettingsCard>
                        <RowAnchor id="accounts">
                            <LinkRow
                                icon="Landmark"
                                onPress={() => router.dismissTo(BALANCES_ACCOUNTS)}
                                title={t("settings.row.accounts")}
                                value={String(accountCount)}
                            />
                        </RowAnchor>
                        <LinkRow
                            icon="DashboardSquare01"
                            onPress={() => router.push("/settings/categories")}
                            title={t("settings.row.categories")}
                            value={String(categoryCount)}
                        />
                        <LinkRow
                            icon="Calendar01"
                            onPress={() => router.push("/settings/time")}
                            title={t("settings.row.timeFrames")}
                            value={weekdayOption ? t(weekdayOption.label) : undefined}
                        />
                        <LinkRow
                            icon="Sunrise"
                            onPress={() => router.push("/settings/upcoming")}
                            title={t("settings.row.upcoming")}
                            value={t(shownHiddenLabel(settings.get("showUpcoming")))}
                        />
                    </SettingsCard>
                    <SettingsCard>
                        <RowAnchor id="incomeTracking">
                            <ToggleRow
                                icon="Banknote"
                                onValueChange={(next) => {
                                    setBool({ db, key: "incomeTracking", value: next });
                                }}
                                title={t("settings.row.incomeTracking")}
                                value={settings.get("incomeTracking")}
                            />
                        </RowAnchor>
                        <RowAnchor id="installmentsByMonth">
                            <ToggleRow
                                detail={t("settings.row.installmentsByMonthDetail")}
                                icon="Calendar01"
                                onValueChange={(next) => {
                                    setBool({ db, key: "installmentsByMonth", value: next });
                                }}
                                testID="toggle-installments-by-month"
                                title={t("settings.row.installmentsByMonth")}
                                value={settings.get("installmentsByMonth")}
                            />
                        </RowAnchor>
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}
