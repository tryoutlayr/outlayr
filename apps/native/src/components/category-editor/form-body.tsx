import { useAtomValue } from "@effect/atom-react/Hooks";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { Ref } from "react";
import { AccessibilityInfo, Platform, Pressable, View } from "react-native";
import type { TextInputInstance } from "react-native";

import { AddedWash } from "@/components/added-wash";
import { CategoryTile } from "@/components/category-tile";
import type { IdentitySelection } from "@/components/identity-picker-shared";
import { LinkRow } from "@/components/list/list-row";
import { ICON_TILE_SIZE } from "@/components/settings/icon-tile";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text, TextInput } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { addedCategoryAtom } from "@/state/category-added";
import { tileHighlight, withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

import type { CategoryEditorFields, CategoryEditorSubcategories } from "./use-category-form";

const ANDROID = Platform.OS === "android";
const ROW_GAP = ANDROID ? "gap-3" : "gap-2.5";
const ROW_BORDER = ANDROID ? "border-m3-outline-variant border-t" : "border-separator border-t";
const LINK_TEXT = ANDROID ? "text-m3-primary" : "text-tint";
const TILE_HIT_SLOP = ((ANDROID ? 48 : 44) - ICON_TILE_SIZE) / 2;

export interface CategoryFormBodyProps {
    /** Off for income and for subcategories, whose colour is not theirs to pick. */
    hasColor: boolean;
    draft: IdentitySelection;
    fields: CategoryEditorFields;
    name: string;
    nameFieldRef: Ref<TextInputInstance>;
    onOpenPicker: () => void;
    subcategories: CategoryEditorSubcategories | null;
    tint: string;
}

export function CategoryFormBody({
    hasColor,
    draft,
    fields,
    name,
    nameFieldRef,
    onOpenPicker,
    subcategories,
    tint,
}: CategoryFormBodyProps) {
    const t = useTranslation();
    const addedId = useAtomValue(addedCategoryAtom)?.id;
    const symbolEmpty = !(draft.icon || draft.emoji);
    const message = fields.failure ?? fields.caption;
    const { failure } = fields;

    useMirror([failure], () => {
        if (Platform.OS === "ios" && failure !== null) {
            AccessibilityInfo.announceForAccessibility(failure);
        }
    });

    return (
        <View className="gap-2">
            <SettingsCard
                footer={
                    symbolEmpty
                        ? t(hasColor ? "transaction.identity.hero.chooseIcon" : "transaction.identity.chooseIcon")
                        : undefined
                }
            >
                <NameRow
                    color={tint}
                    draft={draft}
                    name={name}
                    nameFieldRef={nameFieldRef}
                    onNameChange={fields.onNameChange}
                    onOpenPicker={onOpenPicker}
                    onSubmit={fields.onSubmitName}
                    placeholder={fields.namePlaceholder}
                />
            </SettingsCard>

            {fields.typePickerVisible ? (
                <SegmentedControl
                    onChange={(next) => fields.onIncomeChange(next === 1)}
                    options={[
                        { label: fields.expenseLabel, value: 0 },
                        { label: fields.incomeLabel, value: 1 },
                    ]}
                    value={fields.income ? 1 : 0}
                />
            ) : null}

            {message === null ? null : (
                <Text
                    accessibilityLiveRegion="polite"
                    className={cn("text-footnote px-1 leading-snug", failure === null ? "text-muted" : "text-danger")}
                >
                    {message}
                </Text>
            )}

            {subcategories === null ? null : (
                <SettingsCard title={t("categories.subcategories")}>
                    {subcategories.children.map((child) => (
                        <View className="-mx-3 px-3" key={child.id}>
                            {child.id === addedId ? <AddedWash /> : null}
                            <LinkRow
                                leading={<CategoryTile color={tint} emoji={child.emoji} icon={child.icon} />}
                                onPress={() => subcategories.open(child.id)}
                                title={child.name ?? ""}
                            />
                        </View>
                    ))}
                    <AddSubcategoryRow
                        color={tint}
                        onPress={subcategories.add}
                        title={t("categories.addSubcategory")}
                    />
                </SettingsCard>
            )}
        </View>
    );
}

interface NameRowProps {
    color: string;
    draft: IdentitySelection;
    name: string;
    nameFieldRef: Ref<TextInputInstance>;
    onNameChange: (name: string) => void;
    onOpenPicker: () => void;
    onSubmit: () => void;
    placeholder: string;
}

function NameRow({
    color,
    draft,
    name,
    nameFieldRef,
    onNameChange,
    onOpenPicker,
    onSubmit,
    placeholder,
}: NameRowProps) {
    const t = useTranslation();
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const isEmpty = !(draft.icon || draft.emoji);
    const label = t("categories.field.name");

    const tile = (
        <Pressable
            accessibilityHint={t("transaction.identity.hero.iconHint")}
            accessibilityLabel={t("transaction.identity.hero.icon")}
            accessibilityRole="button"
            className="active:opacity-60"
            hitSlop={TILE_HIT_SLOP}
            onPress={onOpenPicker}
        >
            {isEmpty ? (
                <PlusTile color={color} />
            ) : (
                <CategoryTile color={color} emoji={draft.emoji} icon={draft.icon} />
            )}
        </Pressable>
    );

    const nameLabel = (
        <Text className="text-subtitle text-foreground font-sans-semibold shrink" numberOfLines={1}>
            {label}
        </Text>
    );

    const field = (
        <TextInput
            accessibilityLabel={label}
            autoCapitalize="sentences"
            className={cn("text-subtitle min-h-11 p-0", !largeText && "flex-1 text-right")}
            onChangeText={onNameChange}
            onSubmitEditing={onSubmit}
            placeholder={placeholder}
            placeholderTextColor={colors.muted}
            ref={nameFieldRef}
            returnKeyType="done"
            selectionColor={colors.tint}
            style={{ color: colors.muted }}
            value={name}
        />
    );

    if (largeText) {
        return (
            <View className="gap-1 py-3">
                <View className="flex-row items-center gap-2.5">
                    {tile}
                    {nameLabel}
                </View>
                {field}
            </View>
        );
    }

    return (
        <View className="min-h-12 flex-row items-center gap-2.5 py-1.5">
            {tile}
            {nameLabel}
            {field}
        </View>
    );
}

function AddSubcategoryRow({ color, onPress, title }: { color: string; onPress: () => void; title: string }) {
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const ripple = ANDROID ? { color: withAlpha(colors.foreground, 0.1) } : undefined;

    if (largeText) {
        return (
            <Pressable
                accessibilityRole="button"
                android_ripple={ripple}
                className={cn("py-3 active:opacity-60", ANDROID && "-mx-3 px-3")}
                onPress={onPress}
            >
                <View className={cn("gap-2", ROW_BORDER)}>
                    <PlusTile color={color} />
                    <Text className={cn("text-subtitle font-sans-semibold", LINK_TEXT)}>{title}</Text>
                </View>
            </Pressable>
        );
    }

    return (
        <Pressable
            accessibilityRole="button"
            android_ripple={ripple}
            className={cn("min-h-12 flex-row items-center active:opacity-60", ROW_GAP, ANDROID && "-mx-3 px-3")}
            onPress={onPress}
        >
            <PlusTile color={color} />
            <View className={cn("min-h-12 flex-1 justify-center py-1.5", ROW_BORDER)}>
                <Text className={cn("text-subtitle font-sans-semibold", LINK_TEXT)}>{title}</Text>
            </View>
        </Pressable>
    );
}

function PlusTile({ color }: { color: string }) {
    return (
        <View
            className="items-center justify-center"
            style={{
                backgroundColor: color,
                borderCurve: "continuous",
                borderRadius: ICON_TILE_SIZE * 0.3,
                experimental_backgroundImage: `linear-gradient(${tileHighlight(color)}, ${color})`,
                height: ICON_TILE_SIZE,
                width: ICON_TILE_SIZE,
            }}
        >
            <HugeiconsIcon
                color="#ffffff"
                icon={PlusSignIcon}
                size={Math.round(ICON_TILE_SIZE * 0.6)}
                strokeWidth={2.4}
            />
        </View>
    );
}
