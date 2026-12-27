import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { InputGroup } from "panelui-native/components/input-group";
import { Fragment, useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, LinearTransition } from "react-native-reanimated";

import type { Category, CategoryWithChildren } from "@/data/categories-core";
import { expandedForSelectedCategory, searchCategoryTree } from "@/domain/category-search";
import { useTranslation } from "@/i18n/context";
import { DISSOLVE_MS, EASE_DISSOLVE, EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { CategoryPickerGroup, CategoryRow } from "./category-picker-chrome";
import { Text } from "./text";

const CARD_LAYOUT = LinearTransition.duration(300).easing(EASE_OUT.factory());
const CHILD_IN = FadeIn.duration(DISSOLVE_MS).easing(EASE_DISSOLVE.factory());
const CHILD_OUT = FadeOut.duration(DISSOLVE_MS).easing(EASE_DISSOLVE.factory());
const NONE_BLOCKED: ReadonlySet<string> = new Set();

export function CategorySearchField({ onChange, query }: { onChange: (query: string) => void; query: string }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <InputGroup>
            <InputGroup.Prefix className="px-2.5" isDecorative>
                <HugeiconsIcon color={colors.muted} icon={Search01Icon} size={16} strokeWidth={2} />
            </InputGroup.Prefix>
            <InputGroup.Input
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="never"
                onChangeText={onChange}
                placeholder={t("transaction.category.search")}
                returnKeyType="search"
                size="sm"
                testID="category-search"
                value={query}
            />
            {query.trim().length > 0 ? (
                <InputGroup.Suffix className="px-2.5">
                    <Pressable
                        accessibilityLabel={t("common.clearSearch")}
                        accessibilityRole="button"
                        hitSlop={{ bottom: 15, left: 10, right: 12, top: 15 }}
                        onPress={() => onChange("")}
                        testID="category-search-clear"
                    >
                        <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={15} strokeWidth={2} />
                    </Pressable>
                </InputGroup.Suffix>
            ) : null}
        </InputGroup>
    );
}

interface CategoryTreeProps {
    /** Shown as holders of their children, never as a choice. */
    blocked?: ReadonlySet<string>;
    categories: readonly CategoryWithChildren[];
    /** Rows sit straight on the host's surface, without the group's own. */
    flat?: boolean;
    /** Omitted by hosts that cannot mint a category, which also hides the create action. */
    onCreate?: (name: string) => void;
    onSelect: (category: Category) => void;
    query: string;
    selectedId: string | null;
}

/** Parents with their children folded in, or what `query` finds among them. */
export function CategoryTree({
    blocked = NONE_BLOCKED,
    categories,
    flat = false,
    onCreate,
    onSelect,
    query,
    selectedId,
}: CategoryTreeProps) {
    const t = useTranslation();
    const colors = useColors();
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    const [seededFor, setSeededFor] = useState<string | null | undefined>(undefined);
    const Group = flat ? Fragment : CategoryPickerGroup;

    if (categories.length > 0 && seededFor !== selectedId) {
        setSeededFor(selectedId);
        const holder = expandedForSelectedCategory(categories, selectedId);
        if (holder.size > 0) {
            setExpanded((prev) => new Set([...prev, ...holder]));
        }
    }

    const toggle = (id: string) => {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    };

    const trimmed = query.trim();
    if (trimmed.length === 0) {
        return (
            // Children fade as their parent folds, not as the whole list leaves.
            <LayoutAnimationConfig skipExiting>
                <Group>
                    {categories.map((parent, index) => {
                        const isExpanded = expanded.has(parent.id);
                        return (
                            <Animated.View key={parent.id} layout={CARD_LAYOUT}>
                                <CategoryRow
                                    category={parent}
                                    childCount={parent.children.length}
                                    divided={index > 0}
                                    excluded={blocked.has(parent.id)}
                                    expanded={isExpanded}
                                    onSelect={onSelect}
                                    onToggle={toggle}
                                    selected={parent.id === selectedId}
                                />
                                {isExpanded
                                    ? parent.children.map((child) => (
                                          <Animated.View entering={CHILD_IN} exiting={CHILD_OUT} key={child.id}>
                                              <CategoryRow
                                                  category={child}
                                                  divided
                                                  indented
                                                  onSelect={onSelect}
                                                  selected={child.id === selectedId}
                                              />
                                          </Animated.View>
                                      ))
                                    : null}
                            </Animated.View>
                        );
                    })}
                </Group>
            </LayoutAnimationConfig>
        );
    }

    const matches = searchCategoryTree(categories, query).filter((match) => !blocked.has(match.category.id));
    if (matches.length === 0) {
        return (
            <View className="items-center px-2 pt-8">
                <Text className="text-muted text-subtitle text-center">
                    {t("transaction.category.noMatches", { query: trimmed })}
                </Text>
                {onCreate ? (
                    <Pressable
                        accessibilityRole="button"
                        className="bg-surface mt-3.5 flex-row items-center gap-2 rounded-full px-4 py-2 active:opacity-60"
                        onPress={() => onCreate(trimmed)}
                        testID="category-create"
                    >
                        <HugeiconsIcon color={colors.tint} icon={PlusSignIcon} size={15} strokeWidth={2} />
                        <Text className="font-sans-medium text-callout text-foreground">
                            {t("transaction.category.createNamed", { query: trimmed })}
                        </Text>
                    </Pressable>
                ) : null}
            </View>
        );
    }
    return (
        <Group>
            {matches.map((match, index) => (
                <CategoryRow
                    category={match.category}
                    crumb={match.parent?.name ?? null}
                    divided={index > 0}
                    highlight={match}
                    key={match.category.id}
                    onSelect={onSelect}
                    selected={match.category.id === selectedId}
                />
            ))}
        </Group>
    );
}
