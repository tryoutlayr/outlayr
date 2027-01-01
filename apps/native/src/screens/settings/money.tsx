import { AmountsHiddenContext } from "@/components/amount-text";
import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AreaAmount } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { CurrencyCoins } from "@/components/settings/currency-coin";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SegmentedRow } from "@/components/settings/segmented-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings, useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useFavouriteCurrencies } from "@/data/favourite-currencies";
import { NUMBER_ENTRY_OPTIONS } from "@/data/settings-core";
import { useValuationCoverage } from "@/data/use-valuation-coverage";
import { formatFixed, minorUnitsFor } from "@/domain/money";
import { coverageNote } from "@/domain/valuation-coverage";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { usePageRouter } from "@/navigation/page-router";
import { setBoolSettingCommand, setCurrencyCommand, setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { CurrencyChoice } from "./currency-choice";

const SAMPLE_AMOUNT = 1234.5;
const CENTS_KEYS = 1250;
const CENTS_FIRST = 1;

/** What to type and what it becomes, in the ledger's own decimals. Without any, both ways of typing are the same. */
function numberEntryExample(type: number, currency: string, language: Language) {
    const minorUnits = minorUnitsFor(currency);
    if (type === CENTS_FIRST || minorUnits === 0) {
        return {
            amount: formatFixed(CENTS_KEYS / 10 ** minorUnits, minorUnits, language),
            typed: String(CENTS_KEYS),
        };
    }
    return { amount: formatFixed(12.5, minorUnits, language), typed: formatFixed(12.5, 1, language) };
}

export function MoneySettings() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const setBool = useAtomAction(setBoolSettingCommand);
    const setNumber = useAtomAction(setNumberSettingCommand);
    const setCurrency = useAtomAction(setCurrencyCommand);
    const currency = useGlobalCurrency(db);
    const favourites = useFavouriteCurrencies(db);
    const coverage = useValuationCoverage(db);
    const { state: settings } = useAppSettings();
    const { showCents } = useDisplaySettings().state;
    const hidden = useSetting("hideAmounts");
    const goal = settings.get("moneyGoal");
    const numberEntry = settings.get("numberEntryType");
    return (
        <AmountsHiddenContext value={hidden}>
            <RowFocus>
                {(scroll) => (
                    <AreaPage
                        {...scroll}
                        area="money"
                        header={
                            <AreaAmount
                                amount={SAMPLE_AMOUNT}
                                art={<CurrencyCoins code={currency} size="large" />}
                                caption={t("settings.money.preview")}
                                code={currency}
                            />
                        }
                        title={t("settings.section.money")}
                    >
                        <SettingsCard
                            footer={coverageNote(coverage, t) ?? undefined}
                            title={t("settings.money.currency")}
                        >
                            <CurrencyChoice
                                favourites={favourites}
                                onChange={(code) => setCurrency({ code, db })}
                                onMore={() => router.push("/settings/currency")}
                                value={currency}
                            />
                        </SettingsCard>
                        <SettingsCard
                            footer={t("settings.money.typing", numberEntryExample(numberEntry, currency, language))}
                            title={t("settings.money.amounts")}
                        >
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
                                        value: option.value,
                                    }))}
                                    title={t("settings.row.numberEntry")}
                                    value={numberEntry}
                                />
                            </RowAnchor>
                        </SettingsCard>
                        <SettingsCard title={t("settings.money.goal")}>
                            <RowAnchor id="goal">
                                <LinkRow
                                    detail={goal === null ? undefined : t(`onboarding.goal.answer.${goal}`)}
                                    icon="Target02"
                                    onPress={() => router.push("/settings/goal")}
                                    title={
                                        goal === null ? t("settings.goal.notSet") : t(`onboarding.goal.option.${goal}`)
                                    }
                                />
                            </RowAnchor>
                        </SettingsCard>
                    </AreaPage>
                )}
            </RowFocus>
        </AmountsHiddenContext>
    );
}
