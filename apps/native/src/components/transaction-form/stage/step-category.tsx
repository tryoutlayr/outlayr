import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import ExchangeDollarIcon from "@hugeicons-pro/core-stroke-rounded/ExchangeDollarIcon";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import type { ReactNode } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { CategorySearchField, CategoryTree } from "@/components/category-tree";
import { Text } from "@/components/text";
import type { Category, CategoryWithChildren } from "@/data/categories-core";
import { flattenCategories, quickChoices } from "@/domain/category-choices";
import { useTranslation } from "@/i18n/context";
import { useScreenSize } from "@/navigation/screen-frame";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

import { StageOptionRow } from "./stage-options";
import type { StageOptionItem } from "./stage-options";
import { useStageInline } from "./use-stage-inline";

// Four rows of 38pt pills with 8pt gaps. Past that the options scroll inside the step, or the docked stage would
// push the sentence off the screen.
const MAX_LIST_HEIGHT = 176;

const TILE = 22;

const WIDE_TILE = 34;

const WIDE_ROW_HEIGHT = 52;

const WIDE_COLUMN_GAP = 16;

const WIDE_ROW_GAP = 8;

/** Below this, as in iPad's left column, two columns cut most names short. */
const TWO_COLUMN_MIN_WIDTH = 380;

const SELECTED_ALPHA = 0.13;

// No category id can collide: they are uuids.
const CREATE_OPTION = "__create__";

/** Three rows of ordinary names. */
const QUICK_CHOICES = 7;

interface StepCategoryProps {
    /** The full list has the form's room, behind the header's All. */
    browsing?: boolean;
    categories: readonly CategoryWithChildren[];
    /** Omitted before there is any history to rank: every category is offered as a pill. */
    frequentIds?: readonly string[];
    onCreate?: () => void;
    /** Omitted where an entry cannot carry a category that does not exist yet. */
    onCreateNamed?: (name: string) => void;
    /** Hands a sale of dollars to the exchange form: people file it here as income. */
    onExchange?: () => void;
    onSelect: (category: Category) => void;
    selectedId: string | null;
    wide?: boolean;
}

export function StepCategory({
    browsing = false,
    categories,
    frequentIds,
    onCreate,
    onCreateNamed,
    onExchange,
    onSelect,
    selectedId,
    wide = false,
}: StepCategoryProps) {
    const t = useTranslation();
    const { income: incomeColor, muted, subtle, tint } = useColors();
    const stageInline = useStageInline();
    const { width: paneWidth } = useScreenSize();
    const flat = flattenCategories(categories);

    const exchangeRow = (width?: number) =>
        onExchange === undefined ? null : (
            <Pressable
                accessibilityLabel={t("transaction.exchange.soldDollars")}
                accessibilityRole="button"
                className="flex-row items-center gap-3 rounded-2xl px-3 active:opacity-60"
                onPress={onExchange}
                style={{ height: WIDE_ROW_HEIGHT, width }}
            >
                <CategoryIconTile color={muted} glyph={exchangeGlyph} icon={null} radius={10} size={WIDE_TILE} />
                <Text className="text-subtitle text-foreground flex-1" numberOfLines={2}>
                    {t("transaction.exchange.soldDollars")}
                </Text>
                <HugeiconsIcon color={subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            </Pressable>
        );

    const pick = (id: string) => {
        if (id === CREATE_OPTION) {
            onCreate?.();
            return;
        }
        const picked = flat.find((entry) => entry.category.id === id);
        if (picked) {
            onSelect(picked.category);
        }
    };

    if (wide) {
        const oneColumn = paneWidth < TWO_COLUMN_MIN_WIDTH;
        const columnWidth = oneColumn ? paneWidth : Math.floor((paneWidth - WIDE_COLUMN_GAP) / 2);
        const row = (id: string, label: string, leading: ReactNode, selected: boolean) => (
            <Pressable
                accessibilityLabel={label}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className="flex-row items-center gap-3 rounded-2xl px-3 active:opacity-60"
                key={id}
                onPress={() => pick(id)}
                style={{
                    backgroundColor: selected ? withAlpha(tint, SELECTED_ALPHA) : undefined,
                    height: WIDE_ROW_HEIGHT,
                    width: columnWidth,
                }}
            >
                {leading}
                <Text className="text-subtitle text-foreground shrink" numberOfLines={1}>
                    {label}
                </Text>
            </Pressable>
        );

        return (
            <ScrollView
                contentContainerStyle={{
                    columnGap: WIDE_COLUMN_GAP,
                    flexDirection: "row",
                    flexWrap: "wrap",
                    rowGap: oneColumn ? 0 : WIDE_ROW_GAP,
                }}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                style={{ flex: 1 }}
                testID="stage-categories"
            >
                {flat.map(({ category, label }) =>
                    row(
                        category.id,
                        label,
                        <CategoryIconTile
                            color={category.income ? incomeColor : (category.color ?? muted)}
                            emoji={category.emoji}
                            icon={category.icon}
                            radius={10}
                            size={WIDE_TILE}
                            type="solid"
                        />,
                        category.id === selectedId
                    )
                )}
                {onCreate
                    ? row(
                          CREATE_OPTION,
                          t("categories.addCategory"),
                          <CategoryIconTile
                              color={tint}
                              future
                              glyph={plusGlyph}
                              icon={null}
                              radius={10}
                              size={WIDE_TILE}
                          />,
                          false
                      )
                    : null}
                {exchangeRow(columnWidth)}
            </ScrollView>
        );
    }

    if (browsing) {
        return (
            <BrowseCategories
                categories={categories}
                footer={exchangeRow()}
                onCreate={onCreate}
                onCreateNamed={onCreateNamed}
                onSelect={onSelect}
                selectedId={selectedId}
            />
        );
    }

    const choices = frequentIds === undefined ? flat : quickChoices(flat, frequentIds, selectedId, QUICK_CHOICES);
    const options: StageOptionItem<string>[] = choices.map(({ category, label }) => ({
        id: category.id,
        label,
        leading: (
            <CategoryIconTile
                color={category.income ? incomeColor : (category.color ?? muted)}
                emoji={category.emoji}
                icon={category.icon}
                radius={6}
                size={TILE}
                type="solid"
            />
        ),
    }));
    if (onCreate && choices.length === flat.length) {
        options.push({ id: CREATE_OPTION, label: t("categories.addCategory") });
    }

    return (
        <ScrollView
            keyboardShouldPersistTaps="handled"
            // Android's edit form is a native sheet that claims every vertical drag unless the list opts in.
            nestedScrollEnabled
            scrollEnabled={!stageInline}
            showsVerticalScrollIndicator={false}
            style={stageInline ? undefined : { maxHeight: MAX_LIST_HEIGHT }}
            testID="stage-categories"
        >
            <StageOptionRow onSelect={pick} options={options} selectedId={selectedId} />
            {exchangeRow()}
        </ScrollView>
    );
}

interface BrowseCategoriesProps extends Pick<
    StepCategoryProps,
    "categories" | "onCreate" | "onCreateNamed" | "onSelect" | "selectedId"
> {
    footer: ReactNode;
}

function BrowseCategories({
    categories,
    footer,
    onCreate,
    onCreateNamed,
    onSelect,
    selectedId,
}: BrowseCategoriesProps) {
    const t = useTranslation();
    const { tint } = useColors();
    const stageInline = useStageInline();
    const [query, setQuery] = useState("");

    return (
        <View className={stageInline ? "gap-2" : "flex-1 gap-2"}>
            <CategorySearchField onChange={setQuery} query={query} />
            {/* Out to the screen's edges and back in, so the rows' own padding lines up with the header. */}
            <ScrollView
                className={stageInline ? "android:-mx-4 -mx-5" : "android:-mx-4 -mx-5 flex-1"}
                contentContainerClassName="px-1.5 android:px-0 pb-2"
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                scrollEnabled={!stageInline}
                showsVerticalScrollIndicator={false}
                testID="stage-categories"
            >
                <CategoryTree
                    categories={categories}
                    flat
                    onCreate={onCreateNamed}
                    onSelect={onSelect}
                    query={query}
                    selectedId={selectedId}
                />
                {/* A search with no match offers to create it, except where only a saved category will do. */}
                {query.trim().length === 0 || onCreateNamed === undefined ? (
                    <>
                        <Pressable
                            accessibilityRole="button"
                            className="android:min-h-14 android:gap-4 android:px-5 min-h-[54px] flex-row items-center gap-3 px-3.5 active:opacity-60"
                            onPress={onCreate}
                        >
                            <CategoryIconTile
                                color={tint}
                                future
                                glyph={plusGlyph}
                                icon={null}
                                size={Platform.OS === "android" ? 40 : 34}
                            />
                            <Text className="text-callout font-sans-medium text-foreground">
                                {t("categories.addCategory")}
                            </Text>
                        </Pressable>
                        {footer}
                    </>
                ) : null}
            </ScrollView>
        </View>
    );
}

function plusGlyph({ color, size }: { color: string; size: number }) {
    return <HugeiconsIcon color={color} icon={PlusSignIcon} size={size} strokeWidth={2.4} />;
}

function exchangeGlyph({ color, size }: { color: string; size: number }) {
    return <HugeiconsIcon color={color} icon={ExchangeDollarIcon} size={size} strokeWidth={2} />;
}
