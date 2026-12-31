import AddIcon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { leavesMoneyOut } from "@outlayr/money/budget-spent";
import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import { BUDGET_TYPE, periodsBackTo, shiftWindow, startOfPeriod } from "@outlayr/money/budget-window";
import type { BudgetWindow } from "@outlayr/money/budget-window";
import { Stack, useRouter } from "expo-router";
import { Fragment, use, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import Animated, { Easing, FadeOut, LinearTransition } from "react-native-reanimated";

import type { ActionMenuItem } from "@/components/action-menu";
import { AmountsHiddenContext, HeroNumber } from "@/components/amount-text";
import { CategoryIconTile } from "@/components/category-icon-tile";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import type { CategoryBudgetView, MainBudgetView } from "@/data/budgets";
import { burndownOf, burndownsOf, compareBudgetSeverity, earliestDate } from "@/data/budgets";
import { useCategoryMeta } from "@/data/categories";
import { useLedgerZone } from "@/data/ledger-zone";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import type { Database } from "@/db/client";
import { unlimitedSpend } from "@/domain/balances";
import type { UnlimitedCategory } from "@/domain/balances";
import { monthPace, typicalByCategory } from "@/domain/balances-pace";
import type { MonthPace } from "@/domain/balances-pace";
import { dominantCategory } from "@/domain/budget-dominant";
import { budgetTimeLeftLabel } from "@/domain/budget-math";
import { monthLongTitle } from "@/domain/dates";
import { daysBetween, startOfLocalDay } from "@/domain/local-day";
import { formatAmount } from "@/domain/money";
import { FALLBACK_IDENTITY_COLOR } from "@/domain/transaction-identity";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { budgetMenuItems } from "@/lib/budget-actions";
import { ListDetail, useListSelection } from "@/navigation/list-detail";
import { useTabScroll } from "@/navigation/tab-bar";
import { selectedOrRenamed, useWideSplit } from "@/navigation/wide-split";
import { BudgetBurndownHero } from "@/screens/budgets/components/budget-burndown-hero";
import { BudgetCard, NewBudgetCell } from "@/screens/budgets/components/budget-card";
import { BudgetEmptyState } from "@/screens/budgets/components/budget-empty-state";
import type { LimitTarget } from "@/screens/budgets/components/budget-limit-body";
import { BudgetPeriodStepper } from "@/screens/budgets/components/budget-period-stepper";
import { BudgetRow, SELECTED_ROW_CLASS } from "@/screens/budgets/components/budget-row";
import { OverallBudgetDetail } from "@/screens/budgets/components/overall-budget-detail";
import { BudgetDetail } from "@/screens/budgets/detail";
import { pairs } from "@/screens/budgets/pairs";
import { useColors } from "@/theme/use-colors";

import { CategoryDetail } from "./category-detail";
import { BalancesViewToggle } from "./view-toggle";
import type { BalancesViewToggleProps } from "./view-toggle";

const ROW_REORDER = LinearTransition.duration(420).easing(Easing.out(Easing.cubic));
const ROW_EXIT = FadeOut.duration(200);
const UNCATEGORIZED_KEY = "uncategorized";
const DEVIATION_WIDTH = 96;
// Prefixed so a budget id and a category id can never collide in one pick.
const OVERALL_KEY = "overall";
const BUDGET_PREFIX = "budget:";
const CATEGORY_PREFIX = "category:";
const budgetKey = (id: string) => `${BUDGET_PREFIX}${id}`;
const categoryKey = (id: string) => `${CATEGORY_PREFIX}${id}`;
const noop = () => undefined;

interface BalancesCategoriesProps {
    addMenu: ReactNode;
    /** Rows in their undo window included; this view hides them itself. */
    allBudgets: readonly CategoryBudgetView[];
    contributions: readonly ExpenseContribution[];
    currency: string;
    mainRow: MainBudgetView | null;
    nowMs: number;
    onLimit: (target: LimitTarget) => void;
    onPickCategory: () => void;
    onSelect: (categoryId: string) => void;
    selectedId: string | null;
    toggle: BalancesViewToggleProps;
}

/** What a figure that leaves money out carries after it. */
const partialMark = (exact: boolean, hidden: boolean, currency: string) => (exact || hidden ? "" : ` ${currency}?`);

/** The Categories view of Balances: what each category took this month, against its limit when it has one. */
export function BalancesCategories({
    addMenu,
    allBudgets,
    contributions,
    currency,
    mainRow,
    nowMs,
    onLimit,
    onPickCategory,
    onSelect,
    selectedId,
    toggle,
}: BalancesCategoriesProps) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const router = useRouter();
    const t = useTranslation();
    const colors = useColors();
    const wide = useWideSplit();
    const scrollRef = useRef<ScrollViewInstance>(null);
    const tabScroll = useTabScroll("balances", (y) => scrollRef.current?.scrollTo({ animated: true, y }));
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const largeText = useAccessibilityTextSize();
    const asRows = useSetting("budgetViewStyle") || largeText;
    const firstDayOfMonth = useSetting("firstDayOfMonth");
    const firstWeekday = useSetting("firstWeekday");
    const categoryMeta = useCategoryMeta(db);
    const [gridWidth, setGridWidth] = useState<number | null>(null);
    const [monthOffset, setMonthOffset] = useState(0);
    const { pendingId, requestDelete } = useDeferredDelete("budget");
    const main = mainRow?.id === pendingId ? null : mainRow;
    const budgets = allBudgets.filter((budget) => budget.id !== pendingId);
    const mainBurndown = burndownOf(contributions, nowMs, main, null);
    const burndowns = burndownsOf(contributions, nowMs, budgets);

    if (contributions.length === 0 && mainRow === null && allBudgets.length === 0) {
        return (
            <>
                <Stack.Toolbar placement="right">{addMenu}</Stack.Toolbar>
                <ScrollView
                    className="bg-background"
                    contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20 }}
                    contentInsetAdjustmentBehavior="automatic"
                    ref={scrollRef}
                    {...tabScroll}
                >
                    <BalancesViewToggle {...toggle} />
                    <BudgetEmptyState onAddTransaction={() => router.push("/transactions/create")} />
                </ScrollView>
            </>
        );
    }

    const thisMonth = startOfPeriod(new Date(nowMs), BUDGET_TYPE.month, { firstDayOfMonth, firstWeekday }, zone);
    const month = shiftWindow(thisMonth, BUDGET_TYPE.month, monthOffset, zone);
    const live = monthOffset === 0;
    const limitedIds = budgets.map((budget) => budget.categoryId).filter((id): id is string => id !== null);
    // A closed month lists every category: a limit's figures belong to its own window, not to that month.
    const coveredIds = new Set(live ? limitedIds : []);
    const spend = unlimitedSpend(contributions, month, coveredIds);
    const since = earliestDate(contributions);
    const paceNow = new Date(Math.min(nowMs, month.end.getTime()));
    const mark = partialMark(!leavesMoneyOut(contributions, null, month.start, paceNow), hidden, currency);
    const pace = monthPace({ contributions, month, now: paceNow, since, type: BUDGET_TYPE.month });
    const typicals = typicalByCategory(contributions, month, BUDGET_TYPE.month, since, coveredIds);
    // One scale for every bar, so a row's fill and its tick read against the same axis.
    const barScale = Math.max(1, ...spend.rows.map((row) => Math.max(row.spent, typicals.get(row.categoryId) ?? 0)));
    const hasTypicals = spend.rows.some((row) => row.categoryId !== null && typicals.has(row.categoryId));
    const heroTimeLeft = main ? budgetTimeLeftLabel(main.window, main.type, new Date(nowMs), t) : null;
    const ranked = [...budgets].sort(compareBudgetSeverity);
    const cardWidth = gridWidth === null ? null : gridWidth / 2;
    const money = (amount: number) => formatAmount(amount, currency, false, language);
    const top = main ? dominantCategory(contributions, main.window, Math.min(nowMs, main.window.end.getTime())) : null;
    const topName = top ? categoryMeta.get(top.categoryId)?.name : undefined;
    const sameCadence = budgets.every((budget) => budget.type === budgets[0]?.type);
    // One pick, in the order the list draws: the overall row, then budgets, then limit-free categories.
    const keys = [
        ...(live && main ? [OVERALL_KEY] : []),
        ...(live ? ranked.map((budget) => budgetKey(budget.id)) : []),
        ...spend.rows.flatMap((row) => (row.categoryId === null ? [] : [categoryKey(row.categoryId)])),
    ];
    // Saving a limit replaces a category's row with a budget row, so carry the pick to the budget that took its place.
    const budgetKeyOfCategory = (key: string) => {
        if (!key.startsWith(CATEGORY_PREFIX)) {
            return null;
        }
        const categoryId = key.slice(CATEGORY_PREFIX.length);
        const budget = budgets.find((candidate) => candidate.categoryId === categoryId);
        return budget === undefined ? null : budgetKey(budget.id);
    };
    const selected = wide ? selectedOrRenamed(selectedId, keys, budgetKeyOfCategory) : null;

    const openBudget = (id: string) => {
        if (wide) {
            onSelect(budgetKey(id));
            return;
        }
        router.push(`/balances/${id}`);
    };
    const openOverall = () => {
        if (wide) {
            onSelect(OVERALL_KEY);
            return;
        }
        router.push("/balances/overall");
    };
    const openCategory = (categoryId: string) => {
        const limited = live ? budgets.find((budget) => budget.categoryId === categoryId) : undefined;
        if (limited) {
            openBudget(limited.id);
            return;
        }
        if (wide) {
            onSelect(categoryKey(categoryId));
            return;
        }
        router.push(`/balances/category/${categoryId}?month=${monthOffset}`);
    };
    const menuItems = (budget: CategoryBudgetView) =>
        budgetMenuItems({
            onChangeLimit: () =>
                onLimit({
                    categoryId: budget.categoryId,
                    color: budget.color,
                    emoji: budget.emoji,
                    icon: budget.icon,
                    limit: budget.limit,
                    name: budget.name,
                    type: budget.type,
                    window: budget.window,
                }),
            onDelete: () => requestDelete(budget.id),
            t,
        });

    const paceOrSpentHero = pace ? (
        <PaceHero currency={currency} live={live} mark={mark} month={month} now={paceNow} pace={pace} />
    ) : (
        <View className="pt-3">
            <MonoLabel>{`${t("balances.spent")}${mark}`}</MonoLabel>
            <HeroNumber amount={spend.total} code={currency} showCents={showCents} sign="" />
        </View>
    );

    const list = (
        <>
            <Stack.Toolbar placement="right">{addMenu}</Stack.Toolbar>
            <ScrollView
                className="bg-background"
                contentContainerStyle={{
                    // Clears the floating add button.
                    paddingBottom: 100,
                    paddingHorizontal: 20,
                }}
                contentInsetAdjustmentBehavior="automatic"
                ref={scrollRef}
                {...tabScroll}
                style={{ flex: 1 }}
            >
                <BalancesViewToggle {...toggle} />
                <View className="pt-3">
                    <BudgetPeriodStepper
                        label={firstDayOfMonth === 1 ? monthLongTitle(month.start, language, month.zone) : undefined}
                        maxBack={periodsBackTo(thisMonth, BUDGET_TYPE.month, since, zone)}
                        offset={monthOffset}
                        onStep={setMonthOffset}
                        type={BUDGET_TYPE.month}
                        window={month}
                    />
                </View>

                {wide && live ? (
                    <WideBudgetSections
                        budgets={budgets}
                        contributions={contributions}
                        currency={currency}
                        hero={paceOrSpentHero}
                        heroTimeLeft={heroTimeLeft}
                        main={main}
                        menuItems={menuItems}
                        money={money}
                        nowMs={nowMs}
                        onDelete={requestDelete}
                        onLimit={onLimit}
                        onPressBudget={openBudget}
                        onPressOverall={openOverall}
                        ranked={ranked}
                        sameCadence={sameCadence}
                        selected={selected}
                    />
                ) : (
                    <>
                        {live && main ? (
                            <BudgetBurndownHero
                                budget={main}
                                burndown={mainBurndown}
                                contributions={contributions}
                                currency={currency}
                                dominant={top && topName ? { name: topName, share: top.share } : null}
                                nowMs={nowMs}
                                onPress={openOverall}
                            />
                        ) : (
                            paceOrSpentHero
                        )}
                        {live && budgets.length ? (
                            <View className="pt-6">
                                <BudgetSectionHeader
                                    budgets={budgets}
                                    currency={currency}
                                    money={money}
                                    sameCadence={sameCadence}
                                    title={t("balances.withLimit")}
                                />
                                {asRows ? (
                                    <View className="divide-border divide-y">
                                        {ranked.map((budget) => (
                                            <Animated.View exiting={ROW_EXIT} key={budget.id} layout={ROW_REORDER}>
                                                <BudgetRow
                                                    budget={budget}
                                                    burndown={burndowns.get(budget.id) ?? null}
                                                    contributions={contributions}
                                                    currency={currency}
                                                    heroTimeLeft={heroTimeLeft}
                                                    menuItems={menuItems(budget)}
                                                    nowMs={nowMs}
                                                    onDelete={requestDelete}
                                                    onPress={openBudget}
                                                />
                                            </Animated.View>
                                        ))}
                                    </View>
                                ) : (
                                    // Measured, not flexed: a context menu's self-sizing host
                                    // collapses a `flex-1` card.
                                    <View onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
                                        {pairs([...ranked, null]).map((pair) => (
                                            <View
                                                className="border-border flex-row border-t"
                                                key={pair[0]?.id ?? "new"}
                                            >
                                                {pair.map((budget, index) => {
                                                    if (budget === undefined) {
                                                        return <View className="flex-1" key="empty" />;
                                                    }
                                                    if (budget === null) {
                                                        return (
                                                            <NewBudgetCell
                                                                key="new"
                                                                label={t("budgets.grid.new")}
                                                                onPress={onPickCategory}
                                                                right={index === 1}
                                                                width={cardWidth}
                                                            />
                                                        );
                                                    }
                                                    return (
                                                        <BudgetCard
                                                            budget={budget}
                                                            currency={currency}
                                                            heroTimeLeft={heroTimeLeft}
                                                            key={budget.id}
                                                            menuItems={menuItems(budget)}
                                                            nowMs={nowMs}
                                                            onPress={openBudget}
                                                            right={index === 1}
                                                            width={cardWidth}
                                                        />
                                                    );
                                                })}
                                            </View>
                                        ))}
                                    </View>
                                )}
                            </View>
                        ) : null}
                    </>
                )}

                {spend.rows.length ? (
                    <View className="pt-7">
                        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 pb-2">
                            <MonoLabel>{live ? t("balances.noLimit") : t("budgets.list.categories")}</MonoLabel>
                            <View className="flex-row items-center gap-4">
                                {hasTypicals ? (
                                    <View className="flex-row items-center gap-1.5">
                                        <View className="bg-foreground rounded-full" style={{ height: 8, width: 2 }} />
                                        <MonoLabel>{t("balances.legend.normal")}</MonoLabel>
                                    </View>
                                ) : null}
                                <MonoLabel>{`${money(spend.rows.reduce((sum, row) => sum + row.spent, 0))}${mark}`}</MonoLabel>
                            </View>
                        </View>
                        <View className="border-border divide-border divide-y border-t">
                            {spend.rows.map((row) => {
                                const meta = row.categoryId === null ? undefined : categoryMeta.get(row.categoryId);
                                return (
                                    <SpendRow
                                        color={meta?.color ?? FALLBACK_IDENTITY_COLOR}
                                        currency={currency}
                                        emoji={meta?.emoji ?? null}
                                        icon={meta?.icon ?? null}
                                        key={row.categoryId ?? UNCATEGORIZED_KEY}
                                        name={
                                            row.categoryId === null
                                                ? t("budgets.plan.uncategorized")
                                                : (meta?.name ?? t("budgets.name.default"))
                                        }
                                        onPress={openCategory}
                                        row={row}
                                        scale={barScale}
                                        typical={typicals.get(row.categoryId) ?? null}
                                    />
                                );
                            })}
                        </View>
                    </View>
                ) : null}

                {wide && live ? (
                    <View className="pt-6">
                        <Pressable
                            accessibilityLabel={t("budgets.grid.new")}
                            accessibilityRole="button"
                            className="flex-row items-center gap-3 py-2.5 active:opacity-60"
                            onPress={onPickCategory}
                        >
                            <CategoryIconTile color={colors.foreground} glyph={PlusGlyph} icon={null} size={34} />
                            <Text className="font-sans-semibold text-body text-foreground">
                                {t("budgets.grid.new")}
                            </Text>
                        </Pressable>
                    </View>
                ) : null}
            </ScrollView>
        </>
    );

    if (selected === null) {
        return list;
    }

    return (
        <ListDetail
            detail={<CategoriesDetail db={db} monthOffset={monthOffset} pick={selected} />}
            list={list}
            selection={{ select: onSelect, selectedId: selected }}
        />
    );
}

function CategoriesDetail({ db, monthOffset, pick }: { db: Database; monthOffset: number; pick: string }) {
    if (pick === OVERALL_KEY) {
        return <OverallBudgetDetail db={db} key={pick} onDone={noop} />;
    }
    if (pick.startsWith(BUDGET_PREFIX)) {
        return <BudgetDetail db={db} id={pick.slice(BUDGET_PREFIX.length)} key={pick} onDone={noop} />;
    }
    return (
        <CategoryDetail
            categoryId={pick.slice(CATEGORY_PREFIX.length)}
            initialMonthOffset={monthOffset}
            key={`${pick}:${monthOffset}`}
        />
    );
}

function BudgetSectionHeader({
    budgets,
    currency,
    money,
    sameCadence,
    title,
}: {
    budgets: readonly CategoryBudgetView[];
    currency: string;
    money: (amount: number) => string;
    sameCadence: boolean;
    title: string;
}) {
    const t = useTranslation();
    const hidden = use(AmountsHiddenContext);
    // A limit no rate converts has nothing to set its spending against, so the totals skip both.
    const priced = budgets.filter((budget) => budget.exact || budget.limit !== 0);
    return (
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 pb-2">
            <MonoLabel>{title}</MonoLabel>
            {sameCadence && priced.length > 0 ? (
                <MonoLabel>
                    {t("budgets.spentOfLimit", {
                        limit: money(priced.reduce((sum, budget) => sum + budget.amount, 0)),
                        spent: money(priced.reduce((sum, budget) => sum + budget.spent, 0)),
                    }) +
                        partialMark(
                            budgets.every((budget) => budget.exact),
                            hidden,
                            currency
                        )}
                </MonoLabel>
            ) : null}
        </View>
    );
}

interface WideBudgetSectionsProps {
    /** Shown above the sections when no overall limit takes the hero's place. */
    hero: ReactNode;
    budgets: readonly CategoryBudgetView[];
    contributions: readonly ExpenseContribution[];
    currency: string;
    heroTimeLeft: string | null;
    main: MainBudgetView | null;
    menuItems: (budget: CategoryBudgetView) => readonly ActionMenuItem[];
    money: (amount: number) => string;
    nowMs: number;
    onDelete: (id: string) => void;
    onLimit: (target: LimitTarget) => void;
    onPressBudget: (id: string) => void;
    onPressOverall: () => void;
    ranked: readonly CategoryBudgetView[];
    sameCadence: boolean;
    selected: string | null;
}

function WideBudgetSections({
    budgets,
    contributions,
    currency,
    heroTimeLeft,
    hero,
    main,
    menuItems,
    money,
    nowMs,
    onDelete,
    onLimit,
    onPressBudget,
    onPressOverall,
    ranked,
    sameCadence,
    selected,
}: WideBudgetSectionsProps) {
    const t = useTranslation();
    const colors = useColors();
    const mainMenuItems = main
        ? budgetMenuItems({
              onChangeLimit: () =>
                  onLimit({
                      categoryId: null,
                      limit: main.limit,
                      // Mid-sentence, so the fallback label is lowercased.
                      name: main.customName ?? t("budgets.scope.everything").toLocaleLowerCase(),
                      type: main.type,
                      window: main.window,
                  }),
              onDelete: () => onDelete(main.id),
              t,
          })
        : [];

    return (
        <>
            {main ? null : hero}
            {main ? (
                <View className="pt-3">
                    <MonoLabel>{t("budgets.list.everything")}</MonoLabel>
                    <View className="pt-1">
                        <BudgetRow
                            budget={main}
                            burndown={null}
                            compact
                            contributions={contributions}
                            currency={currency}
                            heroTimeLeft={heroTimeLeft}
                            label={t("budgets.list.allSpending")}
                            menuItems={mainMenuItems}
                            nowMs={nowMs}
                            onDelete={onDelete}
                            onPress={onPressOverall}
                            selected={selected === OVERALL_KEY}
                            tile={<CategoryIconTile color={colors.foreground} icon="Wallet01" size={34} />}
                        />
                    </View>
                </View>
            ) : null}

            {budgets.length ? (
                <View className="pt-6">
                    <BudgetSectionHeader
                        budgets={budgets}
                        currency={currency}
                        money={money}
                        sameCadence={sameCadence}
                        title={t("budgets.list.budgets")}
                    />
                    <View>
                        {ranked.map((budget) => (
                            <Animated.View exiting={ROW_EXIT} key={budget.id} layout={ROW_REORDER}>
                                <BudgetRow
                                    budget={budget}
                                    burndown={null}
                                    compact
                                    contributions={contributions}
                                    currency={currency}
                                    heroTimeLeft={heroTimeLeft}
                                    menuItems={menuItems(budget)}
                                    nowMs={nowMs}
                                    onDelete={onDelete}
                                    onPress={onPressBudget}
                                    selected={selected === budgetKey(budget.id)}
                                />
                            </Animated.View>
                        ))}
                    </View>
                </View>
            ) : null}
        </>
    );
}

function PlusGlyph({ color, size }: { color: string; size: number }) {
    return <HugeiconsIcon color={color} icon={AddIcon} size={size} strokeWidth={2} />;
}

const PACE_KEYS = {
    closed: {
        even: "balances.pace.closedEven",
        over: "balances.pace.closedOver",
        under: "balances.pace.closedUnder",
    },
    live: {
        even: "balances.pace.liveEven",
        over: "balances.pace.liveOver",
        under: "balances.pace.liveUnder",
    },
} as const;

type PaceDirection = "even" | "over" | "under";

const PACE_DELTA_CLASS: Record<PaceDirection, string> = {
    even: "",
    over: "text-over-budget",
    under: "text-income",
};

// Below a twentieth of a normal month, "about" is truer than a figure the reader has to compare.
const PACE_SAME_SHARE = 0.05;

/** Splits a translated template on its placeholders so each figure can be bold and the delta can carry a tone. */
function pacedRuns(template: string, values: Readonly<Record<string, string>>, deltaClass: string): ReactNode[] {
    return template.split(/(\{\w+\})/).map((part, index) => {
        const value = part.startsWith("{") ? values[part.slice(1, -1)] : undefined;
        if (value === undefined) {
            return <Fragment key={index}>{part}</Fragment>;
        }
        return (
            <Text className={cn("font-sans-semibold", part === "{delta}" && deltaClass)} key={index}>
                {value}
            </Text>
        );
    });
}

interface PaceHeroProps {
    currency: string;
    live: boolean;
    /** The `USD?` mark when the month leaves money out, or empty. */
    mark: string;
    month: BudgetWindow;
    now: Date;
    pace: MonthPace;
}

/** A month against the person's own: what they spent, where it ends at this pace, and how that compares. */
function PaceHero({ currency, live, mark, month, now, pace }: PaceHeroProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const monthName = monthLongTitle(month.start, language, month.zone);
    const money = (amount: number) => formatAmount(amount, currency, showCents, language);
    const off = Math.abs(pace.delta) > pace.typical * PACE_SAME_SHARE;
    let direction: PaceDirection = "even";
    if (off) {
        direction = pace.delta > 0 ? "over" : "under";
    }
    const values = {
        delta: money(Math.abs(pace.delta)),
        month: monthName,
        projected: money(pace.projected),
        spent: money(pace.spent),
    };
    const days = Math.max(1, daysBetween(month.start.getTime(), month.end.getTime()));
    const day = Math.min(
        days,
        Math.max(1, daysBetween(month.start.getTime(), startOfLocalDay(now.getTime(), month.zone)) + 1)
    );

    return (
        <View className="pt-3">
            {/* The stepper above already names the month. */}
            {live || mark ? (
                <MonoLabel>{`${live ? t("balances.pace.eyebrow", { day, days }) : ""}${mark}`.trim()}</MonoLabel>
            ) : null}
            <View className="pt-2">
                <Text className="text-foreground text-[22px] leading-[28px]">
                    {pacedRuns(t(PACE_KEYS[live ? "live" : "closed"][direction]), values, PACE_DELTA_CLASS[direction])}
                </Text>
            </View>
        </View>
    );
}

interface SpendRowProps {
    color: string;
    currency: string;
    emoji: string | null;
    icon: string | null;
    name: string;
    onPress: (categoryId: string) => void;
    row: UnlimitedCategory;
    /** The widest of the visible rows, bar and tick alike. */
    scale: number;
    typical: number | null;
}

function SpendRow({ color, currency, emoji, icon, name, onPress, row, scale, typical }: SpendRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const selection = useListSelection();
    const { categoryId } = row;
    const key = categoryId === null ? null : categoryKey(categoryId);
    const selected = selection !== null && key !== null && selection.selectedId === key;
    const amount = formatAmount(row.spent, currency, showCents, language);
    const typicalLabel = typical === null ? null : formatAmount(typical, currency, showCents, language);
    const deviation = typical === null ? 0 : row.spent - typical;
    const over = deviation > 0;
    const percent = (value: number) => Math.min(100, (value / scale) * 100);

    return (
        <Pressable
            accessibilityLabel={
                typicalLabel === null
                    ? `${name}, ${amount}`
                    : t("balances.row.typicalA11y", { amount, name, typical: typicalLabel })
            }
            accessibilityRole={categoryId === null ? "text" : "button"}
            accessibilityState={{ selected }}
            className={cn("flex-row items-center gap-3 py-3 active:opacity-60", selected && SELECTED_ROW_CLASS)}
            disabled={categoryId === null}
            onPress={() => {
                if (categoryId === null) {
                    return;
                }
                if (selection === null) {
                    onPress(categoryId);
                    return;
                }
                selection.select(categoryKey(categoryId));
            }}
        >
            <CategoryIconTile color={color} emoji={emoji} icon={icon} size={30} />
            <View className="flex-1 gap-1">
                <View className="flex-row items-baseline gap-2">
                    <Text className="font-sans-semibold text-body text-foreground flex-1" numberOfLines={1}>
                        {name}
                    </Text>
                    <Text className="font-sans-semibold text-body text-foreground tabular-nums" numberOfLines={1}>
                        {amount}
                    </Text>
                </View>
                <View className="flex-row items-center gap-2">
                    <View className="h-2.5 flex-1 justify-center">
                        <View className="bg-border h-1 w-full rounded-full">
                            <View
                                className={cn("h-1 rounded-full", over ? "bg-over-budget" : "bg-foreground")}
                                style={{ width: `${percent(row.spent)}%` }}
                            />
                        </View>
                        {typical === null ? null : (
                            <View
                                className="bg-foreground absolute rounded-full"
                                style={{ height: 10, left: `${percent(typical)}%`, marginLeft: -1, top: 0, width: 2 }}
                            />
                        )}
                    </View>
                    {/* Fixed, so every row's bar is the same length whatever its deviation text. */}
                    <View className="items-end" style={{ width: DEVIATION_WIDTH }}>
                        {deviation === 0 ? null : (
                            <Text
                                className={cn("text-caption tabular-nums", over ? "text-over-budget" : "text-muted")}
                                numberOfLines={1}
                            >
                                {`${over ? "+" : "-"}${formatAmount(Math.abs(deviation), currency, showCents, language)}`}
                            </Text>
                        )}
                    </View>
                </View>
            </View>
        </Pressable>
    );
}
