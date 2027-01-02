import { SectionList } from "@legendapp/list/section-list";
import type { SectionListRef } from "@legendapp/list/section-list";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { DEVICE_ZONE, zonedCalendar } from "@outlayr/money/zoned-calendar";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { use, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { AmountsHiddenContext, HeroNumber } from "@/components/amount-text";
import { DaySectionHeader } from "@/components/day-section-header";
import { EmptyState, useMark } from "@/components/empty-state";
import { MeasureStrip } from "@/components/import-sheet/measure-strip";
import type { MeasureStripCell } from "@/components/import-sheet/measure-strip";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { TransactionRow } from "@/components/transaction-row";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import { usePendingRowDelete } from "@/data/installment-reads";
import type { InstallmentRow } from "@/data/installment-rows";
import { useNow } from "@/data/use-now";
import { useValuation } from "@/data/use-valuation";
import { budgetDay } from "@/domain/budget-burndown";
import type { Burndown } from "@/domain/budget-burndown";
import { leftPerDay } from "@/domain/budget-math";
import type { BudgetNextStep } from "@/domain/budget-next-step";
import { asCounted } from "@/domain/counted-row";
import { groupByDay } from "@/domain/day-sections";
import { formatAmount } from "@/domain/money";
import { coverageNote, coverageOf } from "@/domain/valuation-coverage";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useTransactionRowActions } from "@/lib/use-transaction-row-actions";
import { useReadableGutter } from "@/navigation/screen-frame";
import { useBarInset } from "@/navigation/tab-bar";
import { MARK_CEILING } from "@/theme/empty-state-ink";
import { useColors } from "@/theme/use-colors";

import { BudgetBurndownChart } from "./budget-burndown-chart";
import { formatDayMonth, HeroVerdict } from "./budget-burndown-hero";
import { BudgetNextStepRow } from "./budget-next-step";
import { InlineEditorKeyboard } from "./inline-editor-keyboard";

interface BudgetDetailViewProps {
    amount: number;
    burndown: Burndown | null;
    closed?: boolean;
    currency: string;
    editor?: ReactNode;
    leftover: number;
    leftPerDayAmount?: number | null;
    /** The limit as saved, when no rate converts it. */
    own?: { amount: number; currency: string } | null;
    onPressTransaction: (row: InstallmentRow) => void;
    overBudget: boolean;
    period: string;
    spent: number;
    step: BudgetNextStep | null;
    stepper?: ReactNode;
    /** Set in a detail pane, where the pane carries the title the pushed screen's header would. */
    tile?: ReactNode;
    title?: string;
    transactions: InstallmentRow[];
    type: number;
    window: BudgetWindow;
}

const CHART_BLEED = 8;
const CHART_HEIGHT = 150;

export function BudgetDetailView({
    period,
    spent,
    amount,
    burndown,
    editor,
    leftover,
    overBudget,
    currency,
    transactions,
    onPressTransaction,
    leftPerDayAmount = null,
    own = null,
    closed = false,
    step,
    stepper = null,
    tile = null,
    title,
    type,
    window,
}: BudgetDetailViewProps) {
    const t = useTranslation();
    const paddingHorizontal = useReadableGutter(20);
    const barInset = useBarInset();
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const db = useDatabase();
    const { displayCurrency, rates } = useValuation(db);
    const nowMs = useNow();
    const reduceMotion = useReducedMotion();
    const { pendingCuotas, pendingId, requestDelete } = usePendingRowDelete(db);
    const openRowActions = useTransactionRowActions(nowMs, requestDelete);
    const listRef = useRef<SectionListRef>(null);
    const rows = transactions.filter((row) => !goesWithPendingDelete(row, pendingId, pendingCuotas));
    const sections = groupByDay(rows, currency, rates, window.zone);
    const note = coverageNote(
        coverageOf(
            transactions.map((row) => asCounted(row, displayCurrency)),
            displayCurrency,
            rates
        ),
        t
    );

    const zone = window.zone ?? DEVICE_ZONE;
    const crossed = step?.kind === "over" ? zonedCalendar(zone).startOfLocalDay(step.day.getTime()) : null;
    const crossedSection = crossed === null ? -1 : sections.findIndex(({ day }) => day.getTime() === crossed);
    const openCrossedDay = () => {
        listRef.current?.scrollToLocation({
            animated: !reduceMotion,
            itemIndex: -1,
            sectionIndex: crossedSection,
            // On iOS the list runs under the bar.
            viewOffset: Platform.OS === "ios" ? headerHeight : 0,
            viewPosition: 0,
        });
    };

    return (
        <InlineEditorKeyboard>
            <SectionList
                ref={listRef}
                // The editor's name field lives in the list header; without this the keyboard covers it.
                automaticallyAdjustKeyboardInsets
                className="bg-background flex-1"
                contentInset={barInset}
                contentInsetAdjustmentBehavior="automatic"
                // `keyboardShouldPersistTaps` stays default so a tap outside blurs the field, which commits the name.
                keyboardDismissMode="on-drag"
                sections={sections}
                keyExtractor={(item) => item.key}
                stickySectionHeadersEnabled={false}
                recycleItems
                contentContainerClassName="pt-2 pb-safe-offset-10"
                contentContainerStyle={{ paddingHorizontal }}
                ListHeaderComponent={
                    <BudgetSummary
                        editor={editor}
                        period={period}
                        spent={spent}
                        amount={amount}
                        burndown={burndown}
                        leftover={leftover}
                        overBudget={overBudget}
                        currency={currency}
                        leftPerDayAmount={leftPerDayAmount}
                        closed={closed}
                        note={note}
                        onPressDay={openCrossedDay}
                        own={own}
                        // A day whose entries the list doesn't show has nowhere to go.
                        step={step?.kind === "over" && crossedSection < 0 ? null : step}
                        stepper={stepper}
                        tile={tile}
                        title={title}
                        type={type}
                        window={window}
                    />
                }
                ListEmptyComponent={
                    <EmptyState
                        body={closed ? t("budgets.detail.emptyClosed") : t("budgets.detail.emptyOpen")}
                        mark={<PeriodFloor closed={closed} />}
                        tier="inFlow"
                    />
                }
                renderSectionHeader={({ section }) => (
                    <DaySectionHeader zone={window.zone} section={section} first={sections[0] === section} />
                )}
                renderItem={({ item }) => (
                    <TransactionRow
                        zone={window.zone}
                        transaction={item}
                        currency={currency}
                        rates={rates}
                        onPress={() => onPressTransaction(item)}
                        menuItems={item.installment ? undefined : openRowActions(item, false)}
                    />
                )}
            />
        </InlineEditorKeyboard>
    );
}

function BudgetSummary({
    period,
    spent,
    amount,
    burndown,
    editor,
    leftover,
    overBudget,
    currency,
    leftPerDayAmount,
    closed,
    note,
    onPressDay,
    own,
    step,
    stepper,
    tile,
    title,
    type,
    window,
}: {
    period: string;
    spent: number;
    amount: number;
    burndown: Burndown | null;
    leftover: number;
    overBudget: boolean;
    currency: string;
    leftPerDayAmount: number | null;
    closed: boolean;
    editor: ReactNode;
    note: string | null;
    onPressDay: () => void;
    own: { amount: number; currency: string } | null;
    step: BudgetNextStep | null;
    stepper: ReactNode;
    tile: ReactNode;
    title: string | undefined;
    type: number;
    window: BudgetWindow;
}) {
    const { showCents } = useDisplaySettings().state;
    const t = useTranslation();
    const { language } = useLanguage();
    const [measured, setMeasured] = useState(0);
    const [scrubDay, setScrubDay] = useState<number | null>(null);
    const scrubbed = scrubDay == null ? null : (burndown?.points[scrubDay - 1] ?? null);
    const balance = scrubbed ? scrubbed.balance : leftover;
    const over = scrubbed ? balance < 0 : overBudget;
    const shownSpent = scrubbed ? scrubbed.spent : spent;
    const spentPct = amount > 0 ? Math.round((shownSpent / amount) * 100) : 0;
    let label: string;
    if (closed) {
        label = over ? t("budgets.detail.overBudget") : t("budgets.detail.unspent");
    } else {
        label = over ? t("budgets.detail.overPeriod", { period }) : t("budgets.detail.leftPeriod", { period });
    }
    const scrubDate = scrubbed ? budgetDay(window, scrubbed.day) : null;
    const scrubLabel = scrubDate ? formatDayMonth(scrubDate, language, window.zone ?? DEVICE_ZONE) : null;
    const footnote = scrubLabel ? t("budgets.hero.onDate", { date: scrubLabel, label }) : label;
    const perDay =
        leftPerDayAmount != null && scrubDate ? Math.max(0, leftPerDay(balance, window, scrubDate)) : leftPerDayAmount;
    const perDayFigure = perDay == null ? null : formatAmount(perDay, currency, perDay < 10, language);
    const limit = own ?? { amount, currency };
    const measures: MeasureStripCell[] = [
        {
            figure: formatAmount(limit.amount, limit.currency, false, language),
            key: "limit",
            label: t("budgets.measure.limit"),
        },
        {
            figure: formatAmount(shownSpent, currency, false, language),
            key: "spent",
            label: t("budgets.measure.spent"),
        },
    ];
    if (perDayFigure !== null) {
        measures.push({
            figure: perDayFigure,
            key: "perDay",
            label: t("budgets.measure.perDay"),
        });
    }

    return (
        <View onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}>
            {title ? (
                <View className="flex-row items-center gap-3 pb-4">
                    {tile}
                    <Text
                        className="text-foreground font-sans-bold flex-1 text-[22px] leading-[28px]"
                        numberOfLines={1}
                    >
                        {title}
                    </Text>
                    {stepper}
                </View>
            ) : null}

            <View className="flex-row items-baseline justify-between">
                <MonoLabel>{scrubLabel ?? period}</MonoLabel>
                {own ? null : <MonoLabel>{t("budgets.detail.percentSpent", { percent: spentPct })}</MonoLabel>}
            </View>

            <BudgetFigure balance={balance} currency={currency} footnote={footnote} over={over} own={own} />

            {burndown ? (
                <View className="pt-4" style={{ marginHorizontal: -CHART_BLEED }}>
                    <View style={{ height: CHART_HEIGHT }}>
                        {measured > 0 ? (
                            <BudgetBurndownChart
                                burndown={burndown}
                                height={CHART_HEIGHT}
                                limit={amount}
                                onScrub={setScrubDay}
                                scrubValue={`${formatAmount(Math.abs(balance), currency, showCents, language)} ${footnote}`}
                                width={measured + CHART_BLEED * 2}
                            />
                        ) : null}
                    </View>
                </View>
            ) : null}

            <View className="pt-3.5">
                <MeasureStrip cells={measures} />
            </View>

            {step ? (
                <BudgetNextStepRow
                    concealed={scrubbed !== null}
                    currency={currency}
                    onPressDay={onPressDay}
                    perDayFigure={perDayFigure}
                    step={step}
                    type={type}
                    window={window}
                />
            ) : null}
            {step || scrubbed ? null : <HeroVerdict burndown={burndown} currency={currency} />}

            {note ? <Text className="text-footnote text-muted pt-3">{note}</Text> : null}

            {stepper && !title ? <View className="border-border border-b py-3">{stepper}</View> : null}

            {editor}

            <View className="pt-7">
                <MonoLabel>{t("budgets.detail.transactions")}</MonoLabel>
            </View>
        </View>
    );
}

function BudgetFigure({
    balance,
    currency,
    footnote,
    over,
    own,
}: {
    balance: number;
    currency: string;
    footnote: string;
    over: boolean;
    own: { amount: number; currency: string } | null;
}) {
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const figure = own ?? { amount: Math.abs(balance), currency };
    return (
        <>
            <View className="flex-row items-baseline gap-2 pt-2">
                <HeroNumber
                    amount={figure.amount}
                    code={figure.currency}
                    sign=""
                    toneClass={over ? "text-over-budget" : "text-foreground"}
                    size={48}
                    showCents={showCents}
                />
                {own && !hidden ? (
                    <Text className="text-subtle text-label font-sans-semibold">{`${currency}?`}</Text>
                ) : null}
            </View>
            {own ? null : <Text className="text-footnote text-muted pt-0.5">{footnote}</Text>}
        </>
    );
}

const FLOOR_W = MARK_CEILING.inFlow;
const FLOOR_H = 40;

function PeriodFloor({ closed }: { closed: boolean }) {
    const ink = useMark();
    const colors = useColors();
    const floor = FLOOR_H - 12;
    const right = FLOOR_W - 2;
    const today = FLOOR_W * 0.55;

    return (
        <Svg height={FLOOR_H} viewBox={`0 0 ${FLOOR_W} ${FLOOR_H}`} width={FLOOR_W}>
            <Path d={`M4 4 V${floor} H${right}`} fill="none" stroke={ink.rule} strokeWidth={1} />
            <Path d={`M4 12 H${right}`} stroke={ink.rule} strokeDasharray="2 5" strokeWidth={1} />
            <Path
                d={`M4 ${floor} H${closed ? right : today}`}
                stroke={colors.foreground}
                strokeLinecap="round"
                strokeWidth={2}
            />
            {closed ? (
                <Path
                    d={`M4 ${floor + 5} V${floor + 10} M${right} ${floor + 5} V${floor + 10} M4 ${floor + 7.5} H${right}`}
                    stroke={ink.rule}
                    strokeWidth={1}
                />
            ) : (
                <>
                    <Path
                        d={`M${today} ${floor} H${right}`}
                        stroke={ink.edge}
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                    />
                    <Path
                        d={`M${today} ${floor - 7} V${floor + 7}`}
                        stroke={colors.foreground}
                        strokeLinecap="round"
                        strokeWidth={1.5}
                    />
                </>
            )}
        </Svg>
    );
}
