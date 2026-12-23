import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useIsFocused, useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ActionMenuItem } from "@/components/action-menu";
import { AmountsHiddenContext } from "@/components/amount-text";
import { Text } from "@/components/text";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { usePaydaySuggestion } from "@/data/payday-suggestion";
import { useRunway } from "@/data/runway";
import type { Runway as RunwayProjection, RunwayMonth, RunwaySource } from "@/data/runway";
import { useNow } from "@/data/use-now";
import { formatSignedAmount } from "@/domain/account-display";
import { formatSentenceDate } from "@/domain/dates";
import { maskedAmount } from "@/domain/money";
import type { DetectedPayday } from "@/domain/payday-detect";
import { buildRunwayDays } from "@/domain/runway-chart";
import { LARGEST_STANDARD_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useEventListener } from "@/lib/lifecycle";
import { TRIGGERS_IN_SHORTCUTS } from "@/lib/wallet-shortcut";
import { useAddMenu } from "@/navigation/add-menu";
import { useRunwayTracking } from "@/navigation/analytics";
import { useReadableGutter } from "@/navigation/screen-frame";
import { useTabScroll } from "@/navigation/tab-bar";
import type { PaydayRhythmParam } from "@/screens/payday";
import { encodePaydayPrefill } from "@/screens/payday/types";
import type { PaydayPrefill } from "@/screens/payday/types";
import { Pins } from "@/screens/tools/pins";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { AccountsSheet } from "./components/accounts-sheet";
import { DueMissing } from "./components/due-missing";
import { GoalsSection } from "./components/goals-section";
import { HeroSection } from "./components/hero-section";
import { MonthColumns } from "./components/month-columns";
import { MonthList } from "./components/month-list";
import { MonthMenu } from "./components/month-menu";
import { RunwayChart } from "./components/runway-chart";
import { RunwayToolbar } from "./components/runway-toolbar";
import { SelectedDaySection } from "./components/selected-day-section";
import { SetupSection } from "./components/setup-section";

export function Runway() {
    const nowMs = useNow();
    const db = useDatabase();
    const runway = useRunway(db, nowMs);
    const scrollRef = useRef<ScrollViewInstance>(null);
    const tabScroll = useTabScroll("(runway)", (y) => scrollRef.current?.scrollTo({ animated: true, y }));
    useAddMenu("log");
    useRunwayTracking(runway.status);
    const suggestion = usePaydaySuggestion(db, nowMs, runway);
    return (
        <RunwayView nowMs={nowMs} runway={runway} scrollRef={scrollRef} suggestion={suggestion} tabScroll={tabScroll} />
    );
}

interface RunwayViewProps {
    nowMs: number;
    runway: RunwayProjection;
    scrollRef?: RefObject<ScrollViewInstance | null>;
    suggestion: DetectedPayday | null;
    tabScroll?: ReturnType<typeof useTabScroll>;
}

export function RunwayView({ nowMs, runway, scrollRef, suggestion, tabScroll }: RunwayViewProps) {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const zone = useLedgerZone(db);
    const payVaries = useMeta(db, "payVaries");
    const { currency } = runway;
    const { showCents } = useDisplaySettings().state;
    const hidden = useSetting("hideAmounts");
    const insets = useSafeAreaInsets();
    const gutter = useReadableGutter(Platform.OS === "android" ? 16 : 17);
    const colors = useColors();
    const m3 = useMaterialColors();
    const largeText = useAccessibilityTextSize();
    const android = Platform.OS === "android";
    const focused = useIsFocused();
    const sheetRef = useRef<BottomSheetModal>(null);
    const createAccount = useCreateAccount();
    const [monthIndex, setMonthIndex] = useState(0);
    const [selectedDay, setSelectedDay] = useState<number | null>(null);
    const calendar = zonedCalendar(zone);
    const hairline = android ? m3.outlineVariant : colors.separator;
    const accent = android ? m3.primary : colors.tint;
    const textColor = android ? "text-m3-on-surface" : "text-foreground";
    const mutedColor = android ? "text-m3-on-surface-variant" : "text-muted";
    const backEnabled = android && focused && selectedDay !== null;

    useEventListener(
        (listener) => {
            if (!backEnabled) {
                return () => undefined;
            }
            const subscription = BackHandler.addEventListener("hardwareBackPress", listener);
            return () => subscription.remove();
        },
        () => {
            setSelectedDay(null);
            return true;
        },
        [backEnabled]
    );

    const { months } = runway;
    const month: RunwayMonth | undefined = months[monthIndex] ?? months[0];
    if (month === undefined) {
        return <View className="bg-background flex-1" />;
    }
    const days = buildRunwayDays(month, zone);
    const selected =
        runway.status !== "projected" || selectedDay === null
            ? null
            : (days.find((day) => day.dayOfMonth === selectedDay) ?? null);
    const monthEndDate = calendar.addDays(month.end, -1);
    const monthEndLabel = t("runway.balance.date", {
        date: formatSentenceDate(monthEndDate, language, zone),
    });
    const selectedDateLabel =
        selected === null
            ? monthEndLabel
            : t("runway.balance.date", {
                  date: formatSentenceDate(selected.date, language, zone),
              });
    const money = (amount: number) =>
        hidden ? maskedAmount(currency) : formatSignedAmount(amount, currency, showCents, language);

    const selectMonth = (index: number) => {
        setMonthIndex(index);
        setSelectedDay(null);
    };
    const sourceHref = (source: RunwaySource): (() => void) | undefined => {
        switch (source.kind) {
            case "transaction": {
                return () => router.push(`/transactions/${source.id}`);
            }
            case "cuota": {
                return () =>
                    router.push({
                        params: { planId: source.planId },
                        pathname: "/installments/[planId]",
                    });
            }
            case "card":
            case "debt":
            case "loan": {
                return () =>
                    router.push({
                        params: { accountId: source.accountId },
                        pathname: "/accounts/[accountId]",
                    });
            }
            case "transfer": {
                return () => router.push(`/transactions/transfers/${source.id}`);
            }
            case "reserve": {
                return undefined;
            }
            default: {
                const unhandled: never = source;
                return unhandled;
            }
        }
    };

    const createBill = () =>
        router.push({
            params: {
                recurringCoefficient: "1",
                recurringType: String(RECURRING_TYPE.monthly),
            },
            pathname: "/transactions/create",
        });
    const openPayday = (rhythm?: PaydayRhythmParam) =>
        router.push(rhythm === undefined ? "/payday" : `/payday?rhythm=${rhythm}`);
    const openImport = () => router.push("/import");
    const editSuggestion = () => {
        if (suggestion === null) {
            return;
        }
        const prefill: PaydayPrefill = {
            accountId: suggestion.latest.accountId,
            amount: suggestion.latest.amount,
            categoryId: suggestion.latest.categoryId,
            currency: suggestion.latest.currency ?? runway.currency,
            name: suggestion.latest.note.trim() || t("payday.title"),
            next: suggestion.next.getTime(),
            pattern: suggestion.pattern,
        };
        router.push({ pathname: "/payday", params: { prefill: encodePaydayPrefill(prefill) } });
    };
    const openBankAlerts = () =>
        router.push(
            Platform.OS === "ios" && TRIGGERS_IN_SHORTCUTS
                ? "/settings/integrations/bank"
                : "/settings/integrations/wallet"
        );

    const monthItems: ActionMenuItem[] = months.map((option, index) => {
        const end = calendar.addDays(option.end, -1);
        return {
            id: `runway-month-${index}`,
            label: t("runway.month.option", {
                amount: money(runway.status === "due" ? option.outflows : option.closing),
                date: formatSentenceDate(end, language, zone),
            }),
            onPress: () => selectMonth(index),
            state: index === monthIndex ? "on" : "off",
        };
    });
    const includedAccounts = runway.accounts.filter((account) => account.included);
    const accountsLabel =
        includedAccounts.length === 1
            ? (includedAccounts[0]?.name ?? t("runway.spendingAccounts"))
            : t("runway.spendingAccounts");

    const title = (
        <Text
            accessibilityRole="header"
            className="font-sans-bold text-foreground"
            maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
            style={styles.titleIos}
        >
            {t("nav.tab.runway")}
        </Text>
    );

    const accountPicker = (
        <Pressable
            accessibilityLabel={accountsLabel}
            accessibilityRole="button"
            className="flex-row items-center gap-1 active:opacity-60"
            hitSlop={8}
            onPress={() => sheetRef.current?.present()}
            testID="runway-accounts"
        >
            <Text
                className="font-sans-medium text-callout"
                style={{ color: accent, flexShrink: 1 }}
                numberOfLines={largeText ? 2 : 1}
            >
                {accountsLabel}
            </Text>
            <HugeiconsIcon color={accent} icon={ArrowDown01Icon} size={14} strokeWidth={2} />
        </Pressable>
    );

    const triggerLabel =
        runway.status === "due"
            ? t("runway.due.by", { date: formatSentenceDate(monthEndDate, language, zone) })
            : selectedDateLabel;
    const monthTrigger = (
        <MonthMenu
            accessibilityLabel={`${triggerLabel}, ${t("runway.month.choose")}`}
            items={monthItems}
            label={triggerLabel}
            testID="runway-month-menu"
        />
    );

    const rowTwo = (
        <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2">
            {monthTrigger}
            {accountPicker}
        </View>
    );

    const chart = (
        <View className="pt-1">
            <RunwayChart
                currency={currency}
                hidden={hidden}
                month={month}
                onSelectDay={(day) => setSelectedDay(day)}
                selectedDay={selectedDay}
                zone={zone}
            />
        </View>
    );

    const dueMissing = (
        <DueMissing
            accounts={runway.accounts}
            accent={accent}
            android={android}
            currency={currency}
            dateLabel={formatSentenceDate(monthEndDate, language, zone)}
            hairline={hairline}
            mutedColor={mutedColor}
            onBill={createBill}
            onEditSuggestion={editSuggestion}
            onOpenPayday={openPayday}
            paydays={runway.paydays}
            payVaries={payVaries}
            suggestion={suggestion}
            textColor={textColor}
        />
    );

    return (
        <AmountsHiddenContext value={hidden}>
            <RunwayToolbar />
            <ScrollView
                {...tabScroll}
                ref={scrollRef}
                className={android ? "bg-m3-surface flex-1" : "bg-background flex-1"}
                contentContainerStyle={{
                    paddingBottom: android ? insets.bottom + 32 : 84,
                    paddingHorizontal: gutter,
                    paddingTop: 0,
                }}
                contentInsetAdjustmentBehavior="automatic"
            >
                {android ? null : title}
                {/* An account left out may be why nothing is projected, so the way back stays on screen. */}
                {runway.status === "setup" && runway.accounts.some((account) => !account.included) ? (
                    <View className="flex-row pt-2">{accountPicker}</View>
                ) : null}
                {runway.status === "setup" ? (
                    <SetupSection
                        accounts={runway.accounts}
                        accentLabel={t("runway.add")}
                        currency={currency}
                        hairline={hairline}
                        hasPayday={runway.paydays.length > 0}
                        onBankAlerts={openBankAlerts}
                        onBill={createBill}
                        onEditSuggestion={editSuggestion}
                        onImport={openImport}
                        onPayday={() => openPayday(payVaries ? "varies" : undefined)}
                        onStarting={() => createAccount()}
                        suggestion={suggestion}
                        textColor={textColor}
                    />
                ) : (
                    <>
                        {rowTwo}
                        <HeroSection
                            android={android}
                            currency={currency}
                            hidden={hidden}
                            language={language}
                            month={month}
                            mutedColor={mutedColor}
                            runway={runway}
                            selected={selected}
                            showCents={showCents}
                            textColor={textColor}
                            zone={zone}
                        />
                        {runway.status === "projected" ? chart : null}
                        {runway.status === "projected" && selected === null ? (
                            <MonthColumns
                                currency={currency}
                                hairline={hairline}
                                largeText={largeText}
                                month={month}
                                monthIndex={monthIndex}
                                showCents={showCents}
                                textColor={textColor}
                                zone={zone}
                            />
                        ) : null}
                        {runway.status === "projected" && selected === null ? (
                            <GoalsSection
                                currency={currency}
                                db={db}
                                goals={runway.reserves}
                                goalsOn={runway.goalsOn}
                                hidden={hidden}
                                language={language}
                                month={month}
                                mutedColor={mutedColor}
                                paydays={runway.paydays}
                                showCents={showCents}
                                textColor={textColor}
                                zone={zone}
                            />
                        ) : null}
                        {runway.status === "due" ? dueMissing : null}
                        {selected === null ? (
                            <MonthList
                                accent={accent}
                                currency={currency}
                                hairline={hairline}
                                language={language}
                                month={month}
                                onPressRow={(source) => sourceHref(source)?.()}
                                onUpcoming={() => router.push("/settings/upcoming")}
                                showBalance={runway.status !== "due"}
                                textColor={textColor}
                                zone={zone}
                            />
                        ) : (
                            <SelectedDaySection
                                accent={accent}
                                currency={currency}
                                days={days}
                                hairline={hairline}
                                hidden={hidden}
                                language={language}
                                mutedColor={mutedColor}
                                nowMs={nowMs}
                                onPressRow={(source) => sourceHref(source)?.()}
                                onSelectDay={setSelectedDay}
                                onShowMonth={() => setSelectedDay(null)}
                                selected={selected}
                                showCents={showCents}
                                textColor={textColor}
                                tintColor={android ? m3.surfaceContainerHigh : colors.surfaceSecondary}
                                zone={zone}
                            />
                        )}
                    </>
                )}
                <Pins />
            </ScrollView>
            <AccountsSheet accounts={runway.accounts} currency={currency} db={db} ref={sheetRef} />
        </AmountsHiddenContext>
    );
}

const styles = StyleSheet.create({
    titleIos: { fontSize: 34, letterSpacing: -1.1, lineHeight: 41, paddingBottom: 6 },
});
