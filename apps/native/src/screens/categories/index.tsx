import { useAtomValue } from "@effect/atom-react/Hooks";
import { Stack } from "expo-router";
import { use, useRef } from "react";
import { View } from "react-native";
import type { ViewInstance } from "react-native";
import Animated, { LayoutAnimationConfig } from "react-native-reanimated";

import { ActionMenu } from "@/components/action-menu";
import type { ActionMenuItem } from "@/components/action-menu";
import { AddedWash } from "@/components/added-wash";
import { AmountsHiddenContext } from "@/components/amount-text";
import { CategoryTile } from "@/components/category-tile";
import { ROW_ARRIVES, ROW_LEAVES, rowsClose } from "@/components/list/card-motion";
import { CardRow } from "@/components/list/card-row";
import { LinkRow } from "@/components/list/list-row";
import { useArea } from "@/components/settings/area-context";
import { AreaAmount } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { SettingsCard } from "@/components/settings/settings-card";
import { SwipeToDelete } from "@/components/swipe-to-delete";
import { Text } from "@/components/text";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useSetting } from "@/contexts/display-settings-context";
import type { Category, CategoryWithChildren } from "@/data/categories-core";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { addedCategoryAtom } from "@/state/category-added";
import { useColors } from "@/theme/use-colors";
import type { ThemeColors } from "@/theme/use-colors";

import { CategoryGridOpen } from "./category-grid-open";
import { SuggestedRow } from "./suggested-row";
import { useCategoryList } from "./use-category-list";
import { useReveal } from "./use-reveal";

// Cancels the card's padding: the swipe clips its row, which has to slide out from under the card's own edge.
const EDGE_TO_EDGE = { marginHorizontal: -12 };

interface BarSegment {
    amount: number;
    color: string;
    id: string;
}

interface CategoriesProps {
    income: boolean;
    onIncomeChange: (income: boolean) => void;
}

export function Categories({ income, onIncomeChange }: CategoriesProps) {
    const colors = useColors();
    const t = useTranslation();
    const amountsHidden = useSetting("hideAmounts");
    const {
        addSuggested,
        census,
        currency,
        deleteCategory,
        exact,
        goToCreate,
        goToEdit,
        goToNewChild,
        goToReorder,
        parents,
        showSuggestions,
        suggestions,
        toggleSuggestions,
        total,
        totals,
        uncategorized,
    } = useCategoryList(income);

    const added = useAtomValue(addedCategoryAtom);
    const { onScroll, reveal, scrollRef } = useReveal();
    // The create sheet can switch kind, so the new category may belong to the list that is not showing.
    useMirror([added], () => {
        if (added !== null && added.income !== income) {
            onIncomeChange(added.income);
        }
        return undefined;
    });

    const tileColor = (parent: CategoryWithChildren) => (income ? colors.income : (parent.color ?? colors.foreground));
    const caption = t(income ? "categories.month.income" : "categories.month.expense");
    const segments: BarSegment[] = parents.flatMap((parent) => {
        const amount = totals.get(parent.id) ?? 0;
        return amount > 0 ? [{ amount, color: tileColor(parent), id: parent.id }] : [];
    });

    return (
        <>
            <Stack.Screen.BackButton displayMode="minimal" />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    accessibilityLabel={t(
                        showSuggestions ? "categories.a11y.hideSuggestions" : "categories.a11y.showSuggestions"
                    )}
                    onPress={toggleSuggestions}
                >
                    <Stack.Toolbar.Icon {...toolbarIcon(showSuggestions ? "suggestionsOn" : "suggestionsOff")} />
                </Stack.Toolbar.Button>
                <Stack.Toolbar.Button
                    accessibilityLabel={t("categories.a11y.reorder")}
                    hidden={parents.length <= 1}
                    onPress={goToReorder}
                >
                    <Stack.Toolbar.Icon {...toolbarIcon("reorder")} />
                </Stack.Toolbar.Button>
                <Stack.Toolbar.Button accessibilityLabel={t("categories.a11y.new")} onPress={goToCreate}>
                    <Stack.Toolbar.Icon {...toolbarIcon("add")} />
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <AmountsHiddenContext value={amountsHidden}>
                <AreaPage
                    area="ledger"
                    header={
                        <CategoriesHeader
                            amount={total}
                            caption={exact || amountsHidden ? caption : `${caption} · ${currency}?`}
                            code={currency}
                            segments={segments}
                            uncategorized={uncategorized}
                        />
                    }
                    onScroll={onScroll}
                    scrollRef={scrollRef}
                    title={t("categories.title")}
                >
                    <View className="pb-3">
                        <SegmentedControl
                            onChange={(value) => onIncomeChange(value === 1)}
                            options={[
                                { label: t("categories.kinds.expense"), value: 0 },
                                { label: t("categories.kinds.income"), value: 1 },
                            ]}
                            value={income ? 1 : 0}
                        />
                    </View>
                    <SettingsCard footer={parents.length === 0 ? undefined : census}>
                        <LayoutAnimationConfig key={income ? "income" : "expense"} skipEntering>
                            {parents.length === 0 ? (
                                <CardRow key="empty">
                                    <CategoriesEmpty colors={colors} income={income} />
                                </CardRow>
                            ) : null}
                            {parents.map((parent) => (
                                <Animated.View
                                    entering={ROW_ARRIVES}
                                    exiting={ROW_LEAVES}
                                    key={parent.id}
                                    layout={rowsClose}
                                    // Or the Delete behind the row shows through on Android while it fades.
                                    needsOffscreenAlphaCompositing
                                    style={EDGE_TO_EDGE}
                                >
                                    <CategoryRow
                                        added={added !== null && (added.parentId ?? added.id) === parent.id}
                                        category={parent}
                                        currency={currency}
                                        onAddChild={goToNewChild}
                                        onDelete={deleteCategory}
                                        onEdit={goToEdit}
                                        onReveal={(row) => {
                                            if (added?.scroll) {
                                                void reveal(row);
                                            }
                                        }}
                                        tileColor={tileColor(parent)}
                                        total={totals.get(parent.id) ?? 0}
                                    />
                                </Animated.View>
                            ))}
                        </LayoutAnimationConfig>
                    </SettingsCard>
                    {showSuggestions && suggestions.length > 0 ? (
                        <SettingsCard leaves title={t("categories.suggestions")}>
                            <LayoutAnimationConfig key={income ? "income" : "expense"} skipEntering skipExiting>
                                {/* One view, or the config also stops the fade of a single row. */}
                                <View collapsable={false}>
                                    {suggestions.map((preset) => (
                                        <CardRow key={`${preset.name}:${preset.icon}`}>
                                            <SuggestedRow
                                                color={income ? colors.income : preset.color}
                                                onAdd={addSuggested}
                                                preset={preset}
                                            />
                                        </CardRow>
                                    ))}
                                </View>
                            </LayoutAnimationConfig>
                        </SettingsCard>
                    ) : null}
                </AreaPage>
            </AmountsHiddenContext>
        </>
    );
}

function CategoriesHeader({
    amount,
    caption,
    code,
    segments,
    uncategorized,
}: {
    amount: number;
    caption: string;
    code: string;
    segments: readonly BarSegment[];
    uncategorized: number;
}) {
    const { cents } = useArea();
    const hidden = use(AmountsHiddenContext);
    const bars =
        uncategorized > 0 ? [...segments, { amount: uncategorized, color: cents, id: "uncategorized" }] : segments;
    return (
        <View>
            <AreaAmount amount={amount} caption={caption} code={code} />
            {!hidden && bars.length > 0 ? (
                <View
                    accessibilityElementsHidden
                    className="mt-[11px] h-4 flex-row gap-[3px]"
                    importantForAccessibility="no-hide-descendants"
                >
                    {bars.map((bar) => (
                        <View
                            key={bar.id}
                            style={{
                                backgroundColor: bar.color,
                                borderRadius: 4,
                                flexBasis: 0,
                                flexGrow: bar.amount,
                                minWidth: 4,
                            }}
                        />
                    ))}
                </View>
            ) : null}
        </View>
    );
}

function CategoriesEmpty({ income, colors }: { income: boolean; colors: ThemeColors }) {
    const t = useTranslation();
    return (
        <View className="items-center gap-3 px-8 py-10">
            <CategoryGridOpen colors={colors} />
            <Text className="font-sans-medium text-body text-muted text-center italic">
                {t(income ? "categories.empty.income" : "categories.empty.expense")}
            </Text>
        </View>
    );
}

interface CategoryRowProps {
    added: boolean;
    category: CategoryWithChildren;
    currency: string;
    onAddChild: (parent: CategoryWithChildren) => void;
    onDelete: (category: Category, hasChildren: boolean) => void;
    onEdit: (category: Category) => void;
    onReveal: (row: ViewInstance | null) => void;
    tileColor: string;
    total: number;
}

function CategoryRow({
    added,
    category,
    currency,
    onAddChild,
    onDelete,
    onEdit,
    onReveal,
    tileColor,
    total,
}: CategoryRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const hidden = use(AmountsHiddenContext);
    const row = useRef<ViewInstance>(null);
    const childNames = category.children.flatMap((child) => (child.name ? [child.name] : []));
    const detail = childNames.length > 0 ? childNames.join(", ") : undefined;
    const title = category.name ?? "";
    const hasChildren = category.children.length > 0;
    const remove = () => onDelete(category, hasChildren);
    const menuItems: ActionMenuItem[] = [
        { id: "edit", label: t("common.edit"), onPress: () => onEdit(category) },
        { id: "addChild", label: t("categories.addSubcategory"), onPress: () => onAddChild(category) },
        { destructive: true, id: "delete", label: t("common.delete"), onPress: remove },
    ];
    const accessibilityLabel = hidden ? [title, detail, t("log.amounts.hidden")].filter(Boolean).join(", ") : undefined;

    return (
        <SwipeToDelete onDelete={remove}>
            <ActionMenu items={menuItems} owner={category.id}>
                <View className="bg-settings-card px-3" ref={row}>
                    {added ? <AddedWash onShown={() => onReveal(row.current)} /> : null}
                    <LinkRow
                        accessibilityLabel={accessibilityLabel}
                        detail={detail}
                        leading={<CategoryTile color={tileColor} emoji={category.emoji} icon={category.icon} />}
                        onPress={() => onEdit(category)}
                        title={title}
                        value={hidden ? maskedAmount(currency) : formatAmount(total, currency, false, language)}
                        valueTone={total > 0 && !hidden ? "strong" : "muted"}
                    />
                </View>
            </ActionMenu>
        </SwipeToDelete>
    );
}
