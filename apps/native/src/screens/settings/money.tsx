import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { View } from "react-native";

import { LinkRow, PickerRow, ToggleRow } from "@/components/list/list-row";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SegmentedRow } from "@/components/settings/segmented-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useAppSettings, useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { NUMBER_ENTRY_OPTIONS } from "@/data/settings-core";
import { useValuationCoverage } from "@/data/use-valuation-coverage";
import { formatAmount, minorUnitsFor } from "@/domain/money";
import type { MoneyGoal } from "@/domain/money-goal";
import { coverageNote } from "@/domain/valuation-coverage";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { SILENT } from "@/state/atom-command";
import { setMoneyGoalCommand } from "@/state/onboarding-commands";
import { setBoolSettingCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const SAMPLE_AMOUNT = 1284.5;
// Matches the 1284 the `settings.numberEntry.type1Note` copy says to type.
const CENTS_LAST_KEYS = 1284;

const UNSET_GOAL = "unset";

const GOAL_OPTIONS = [
    { label: "onboarding.goal.option.track", value: "track" },
    { label: "onboarding.goal.option.spendLess", value: "spendLess" },
    { label: "onboarding.goal.option.save", value: "save" },
    { label: "onboarding.goal.option.payDebt", value: "payDebt" },
] as const satisfies readonly { label: TranslationKey; value: MoneyGoal }[];

export function MoneySettings() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const setBool = useAtomAction(setBoolSettingCommand);
    const setNumber = useAtomAction(setNumberSettingCommand);
    const setMoneyGoal = useAtomAction(
        setMoneyGoalCommand,
        {
            onFailure: (cause) => console.error("Saving the money goal failed", Cause.squash(cause)),
        },
        SILENT
    );
    const currency = useGlobalCurrency(db);
    const coverage = useValuationCoverage(db);
    const { state: settings } = useAppSettings();
    const { showCents } = useDisplaySettings().state;
    const moneyGoal = settings.get("moneyGoal");
    const goalOptions: readonly { label: string; value: MoneyGoal | typeof UNSET_GOAL }[] = [
        ...(moneyGoal === null ? ([{ label: t("settings.goal.notSet"), value: UNSET_GOAL }] as const) : []),
        ...GOAL_OPTIONS.map((option) => ({ label: t(option.label), value: option.value })),
    ];
    const previewAmount = formatAmount(SAMPLE_AMOUNT, currency, showCents, language);
    const centsLastAmount = formatAmount(CENTS_LAST_KEYS / 10 ** minorUnitsFor(currency), currency, true, language);
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage {...scroll} area="money" title={t("settings.section.money")}>
                    <SettingsCard
                        accessory={
                            <View className="flex-row items-baseline gap-2">
                                <Text className="text-muted text-subtitle">{t("settings.controls.preview")}</Text>
                                <Text className="text-foreground text-callout font-mono-medium tabular-nums">
                                    {previewAmount}
                                </Text>
                            </View>
                        }
                        footer={coverageNote(coverage, t) ?? undefined}
                        title={t("settings.section.money")}
                    >
                        <LinkRow
                            icon="Coins01"
                            onPress={() => router.push("/settings/currency")}
                            title={t("settings.row.currency")}
                            value={currency}
                        />
                        <RowAnchor id="goal">
                            <PickerRow
                                icon="Star"
                                onChange={(next: MoneyGoal | typeof UNSET_GOAL) => {
                                    if (next === UNSET_GOAL) {
                                        return;
                                    }
                                    setMoneyGoal({ db, goal: next, source: "settings" });
                                }}
                                options={goalOptions}
                                title={t("settings.row.goal")}
                                value={moneyGoal ?? UNSET_GOAL}
                            />
                        </RowAnchor>
                        <RowAnchor id="displayCents">
                            <ToggleRow
                                icon="BadgeCent"
                                onValueChange={(next) => {
                                    setBool({ db, key: "showCents", value: next });
                                }}
                                testID="toggle-display-cents"
                                title={t("settings.row.displayCents")}
                                value={showCents}
                            />
                        </RowAnchor>
                        <RowAnchor id="numberEntry">
                            <SegmentedRow
                                icon="Calculator01"
                                onChange={(next) => {
                                    setNumber({ db, key: "numberEntryType", value: next });
                                }}
                                options={NUMBER_ENTRY_OPTIONS.map((option) => ({
                                    label: t(option.label),
                                    note: t(option.note, { amount: centsLastAmount }),
                                    value: option.value,
                                }))}
                                title={t("settings.row.numberEntry")}
                                value={settings.get("numberEntryType")}
                            />
                        </RowAnchor>
                    </SettingsCard>
                </AreaPage>
            )}
        </RowFocus>
    );
}
