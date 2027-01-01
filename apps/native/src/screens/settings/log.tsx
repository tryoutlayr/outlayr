import { View } from "react-native";

import { AmountsHiddenContext } from "@/components/amount-text";
import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { AreaAmount } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts, useOverviewOf } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { usePaymentsToPay } from "@/data/payments-to-pay";
import { useCategoryCount } from "@/data/settings-counts";
import { useNow } from "@/data/use-now";
import { BALANCES_ACCOUNTS } from "@/domain/balances";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const MONDAY = 2;
const CARD = { height: 53, width: 84 };
/** Back to front, on the picture's own 110 by 68. */
const CARDS = [
    { color: "#a8566c", right: 26, rotate: "-15deg", top: 0 },
    { color: "#ac7137", right: 14, rotate: "-5deg", top: 6 },
    { color: "#2f6fa8", right: 0, rotate: "6deg", top: 15 },
] as const;

const CARD_PILE = (
    <View style={{ height: 68, width: 110 }}>
        {CARDS.map(({ color, right, rotate, top }) => (
            <View
                className="absolute"
                key={color}
                style={{
                    ...CARD,
                    backgroundColor: color,
                    borderCurve: "continuous",
                    borderRadius: 10,
                    boxShadow: "-1px 1px 4px rgba(23, 21, 15, 0.17)",
                    right,
                    top,
                    transform: [{ rotate }],
                }}
            >
                <View
                    className="absolute rounded-[2px]"
                    style={{ backgroundColor: "rgba(255, 255, 255, 0.65)", height: 6, left: 5, top: 6, width: 8 }}
                />
            </View>
        ))}
    </View>
);

function LedgerTotal({ hidden }: { hidden: boolean }) {
    const db = useDatabase();
    const t = useTranslation();
    const currency = useGlobalCurrency(db);
    const accounts = useBankAccounts(db);
    const { overview } = useOverviewOf(db, accounts, currency, useNow());
    const caption = t("settings.log.inAccounts", { count: accounts.length });
    return (
        <AmountsHiddenContext value={hidden}>
            <AreaAmount
                // No accounts means no overview, and a total of zero.
                amount={overview?.total ?? 0}
                art={CARD_PILE}
                // An account in a currency with no rate counts as zero in the total, as on the Settings tile.
                caption={hidden || (overview?.exact ?? true) ? caption : `${caption} · ${currency}?`}
                code={currency}
            />
        </AmountsHiddenContext>
    );
}

export function LogSettings() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const setBool = useAtomAction(setBoolSettingCommand);
    const accountCount = useBankAccounts(db).length;
    const categoryCount = useCategoryCount(db);
    const toPay = usePaymentsToPay(db, useNow());
    const { state: settings } = useAppSettings();
    const upcoming = toPay === 0 ? t("settings.log.nothingToPay") : t("settings.log.toPay", { count: toPay });
    return (
        <RowFocus>
            {(scroll) => (
                <AreaPage
                    {...scroll}
                    area="ledger"
                    header={<LedgerTotal hidden={settings.get("hideAmounts")} />}
                    title={t("settings.section.ledger")}
                >
                    <SettingsCard>
                        <RowAnchor id="accounts">
                            <LinkRow
                                icon="CreditCard"
                                onPress={() => router.dismissTo(BALANCES_ACCOUNTS)}
                                title={t("settings.row.accounts")}
                                value={String(accountCount)}
                            />
                        </RowAnchor>
                    </SettingsCard>
                    <SettingsCard title={t("settings.log.section")}>
                        <LinkRow
                            icon="SaleTag01"
                            onPress={() => router.push("/settings/categories")}
                            title={t("settings.row.categories")}
                            value={String(categoryCount)}
                        />
                        <LinkRow
                            icon="Calendar01"
                            onPress={() => router.push("/settings/time")}
                            title={t("settings.row.timeFrames")}
                            value={t(
                                settings.get("firstWeekday") === MONDAY
                                    ? "settings.log.fromMonday"
                                    : "settings.log.fromSunday"
                            )}
                        />
                        <LinkRow
                            icon="Clock01"
                            onPress={() => router.push("/settings/upcoming")}
                            title={t("settings.row.upcoming")}
                            value={settings.get("showUpcoming") ? upcoming : t("common.hidden")}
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
                                icon="Calendar03"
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
