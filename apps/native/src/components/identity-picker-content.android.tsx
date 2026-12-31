import { SegmentedButton, SingleChoiceSegmentedButtonRow, Text as ComposeText } from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
import AlertCircleIcon from "@hugeicons-pro/core-stroke-rounded/AlertCircleIcon";
import CheckmarkCircle02Icon from "@hugeicons-pro/core-stroke-rounded/CheckmarkCircle02Icon";
import Image01Icon from "@hugeicons-pro/core-stroke-rounded/Image01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Image } from "expo-image";
import { useState } from "react";
import type { ReactNode } from "react";
import { FlatList, Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import {
    IDENTITY_TAB_LABEL,
    initialIdentityTab,
    TRANSACTION_TABS,
    withEmoji,
    withIcon,
} from "@/components/identity-picker-shared";
import type { IdentityPickerContentProps, IdentityTab } from "@/components/identity-picker-shared";
import {
    ColorSwatch,
    emojiGrid,
    iconGrid,
    SYMBOL_CARD_PADDING,
    SYMBOL_CARD_RADIUS,
    SYMBOL_GAP,
    SYMBOL_MARGIN,
    SymbolEmojiCell,
    SymbolIconCell,
} from "@/components/identity-symbol-cells";
import { MaterialHost } from "@/components/material-host";
import { OutlinedTextField } from "@/components/material/outlined-field";
import { SheetSearchBar } from "@/components/settings/sheet-search-bar";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useIdentityPickerActions } from "@/components/use-identity-picker-actions";
import { LINK_FOUND_LABEL, shownLinkStatus } from "@/components/use-link-logo";
import type { LinkStatus, useLinkLogo } from "@/components/use-link-logo";
import { CATEGORY_PALETTE } from "@/data/categories-core";
import { CATEGORY_EMOJI_GROUPS, CATEGORY_ICON_GROUPS, iconKeysMatching } from "@/domain/category-icon-catalog";
import { useKeyboardRoom } from "@/hooks/use-keyboard-room";
import type { TranslateFn } from "@/i18n/context";
import { useTranslation } from "@/i18n/context";
import { chunkRows } from "@/lib/chunk";
import { useHaptics } from "@/lib/use-haptics";
import { useScreenSize } from "@/navigation/screen-frame";
import { pickHandoffPhotoCommand } from "@/state/identity-commands";
import { SANS_BY_WEIGHT } from "@/theme/body-fonts";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

export { CATEGORY_TABS, TRANSACTION_TABS } from "@/components/identity-picker-shared";

/** App-icon squircle for the photo well (radius ≈ 0.226 · size, matching the hero). */
const PHOTO_WELL = 132;
const PHOTO_WELL_RADIUS = 30;
const PRESSED_ALPHA = 0.1;
/** What a 40dp swatch needs on each side to reach 48dp. */
const SWATCH_SLOP = 4;
const NO_USED_COLORS: string[] = [];

type GridRow =
    | { key: string; kind: "header"; title: string }
    | { key: string; kind: "cells"; items: readonly string[]; first: boolean; last: boolean };

/** The rows of one card. Each paints its own slice of it, so the list can still recycle them. */
function cardRows(id: string, items: readonly string[], columns: number): GridRow[] {
    return chunkRows(items, columns).map((row, index, all) => ({
        first: index === 0,
        items: row,
        key: `${id}:${index}`,
        kind: "cells" as const,
        last: index === all.length - 1,
    }));
}

function gridRows(groups: readonly { title: string; items: readonly string[] }[], columns: number): GridRow[] {
    return groups.flatMap((group) => [
        { key: `h:${group.title}`, kind: "header" as const, title: group.title },
        ...cardRows(group.title, group.items, columns),
    ]);
}

function glyphRows(
    tab: IdentityTab,
    query: string,
    t: TranslateFn,
    labelFor: (key: string) => string,
    columns: { emoji: number; icon: number }
): GridRow[] {
    if (tab === "emoji") {
        return gridRows(
            CATEGORY_EMOJI_GROUPS.map((group) => ({ items: group.emoji, title: t(group.titleKey) })),
            columns.emoji
        );
    }
    if (query.trim() !== "") {
        return cardRows("q", iconKeysMatching(query, labelFor), columns.icon);
    }
    return gridRows(
        CATEGORY_ICON_GROUPS.map((group) => ({ items: group.keys, title: t(group.titleKey) })),
        columns.icon
    );
}

/** Picks apply as they are made, so the header's close button is the Done. */
export function IdentityPickerHost({
    value,
    onChange,
    tabs = TRANSACTION_TABS,
    title,
    usedColors = NO_USED_COLORS,
    showsColorRail = true,
    onDone,
    onLinkedWebsite,
}: IdentityPickerContentProps) {
    const { width } = useScreenSize();
    const t = useTranslation();
    const m3 = useMaterialColors();
    const haptics = useHaptics();
    const iconCells = iconGrid(width, useWindowDimensions().fontScale);
    const emojiCells = emojiGrid(width);
    const [tab, setTab] = useState<IdentityTab>(() => initialIdentityTab(value, tabs));
    const [query, setQuery] = useState("");
    const keyboardRoom = useKeyboardRoom();
    const { labelFor, link, photoFailed, pickColor, pickPhoto } = useIdentityPickerActions(
        { value, onChange, onLinkedWebsite },
        pickHandoffPhotoCommand,
        t,
        haptics
    );

    const pickGlyph = (item: string) => {
        haptics("selection");
        link.drop();
        onChange(tab === "emoji" ? withEmoji(value, item) : withIcon(value, item));
    };

    const rows =
        tab === "photo"
            ? []
            : glyphRows(tab, query, t, labelFor, { emoji: emojiCells.columns, icon: iconCells.columns });
    const cell = tab === "emoji" ? emojiCells.cell : iconCells.cell;

    let panel: ReactNode;
    if (tab === "photo") {
        panel = (
            <PhotoPanel
                failed={photoFailed}
                link={link}
                onColorChange={(color) => {
                    haptics("selection");
                    onChange({ ...value, photoColor: color });
                }}
                onPick={pickPhoto}
                photoColor={value.photoColor}
                uri={value.photoUri}
            />
        );
    } else {
        const selected = tab === "emoji" ? value.emoji : value.icon;
        panel = (
            <FlatList
                ListEmptyComponent={
                    <Text className="text-caption pt-16 text-center font-sans" style={{ color: m3.onSurfaceVariant }}>
                        {t("transaction.identity.noIcons")}
                    </Text>
                }
                // Dragging the glyphs also puts the search keyboard away.
                contentContainerStyle={{ paddingBottom: 24, paddingHorizontal: SYMBOL_MARGIN }}
                data={rows}
                initialNumToRender={12}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) =>
                    item.kind === "header" ? (
                        <Text
                            accessibilityRole="header"
                            className="font-sans-bold text-caption px-1 pt-3 pb-2"
                            style={{ color: m3.onSurfaceVariant }}
                        >
                            {item.title}
                        </Text>
                    ) : (
                        <View
                            className="bg-settings-card flex-row"
                            style={{
                                borderBottomLeftRadius: item.last ? SYMBOL_CARD_RADIUS : 0,
                                borderBottomRightRadius: item.last ? SYMBOL_CARD_RADIUS : 0,
                                borderTopLeftRadius: item.first ? SYMBOL_CARD_RADIUS : 0,
                                borderTopRightRadius: item.first ? SYMBOL_CARD_RADIUS : 0,
                                gap: SYMBOL_GAP,
                                paddingBottom: item.last ? SYMBOL_CARD_PADDING : SYMBOL_GAP,
                                paddingHorizontal: SYMBOL_CARD_PADDING,
                                paddingTop: item.first ? SYMBOL_CARD_PADDING : 0,
                            }}
                        >
                            {item.items.map((glyph) =>
                                tab === "emoji" ? (
                                    <SymbolEmojiCell
                                        emoji={glyph}
                                        key={glyph}
                                        onPress={() => pickGlyph(glyph)}
                                        selected={glyph === selected}
                                        size={cell}
                                    />
                                ) : (
                                    <SymbolIconCell
                                        iconKey={glyph}
                                        key={glyph}
                                        label={labelFor(glyph)}
                                        onPress={() => pickGlyph(glyph)}
                                        selected={glyph === selected}
                                        size={cell}
                                    />
                                )
                            )}
                        </View>
                    )
                }
                showsVerticalScrollIndicator={false}
            />
        );
    }

    return (
        <View className="bg-m3-surface-container-low flex-1" style={{ paddingBottom: keyboardRoom }}>
            <SheetHeader onClose={onDone} title={title} />

            <MaterialHost matchContents={{ vertical: true }} style={{ marginBottom: 12, marginHorizontal: 16 }}>
                <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
                    {tabs.map((option) => (
                        <SegmentedButton key={option} onClick={() => setTab(option)} selected={tab === option}>
                            <SegmentedButton.Label>
                                <ComposeText style={{ fontFamily: SANS_BY_WEIGHT[400] }}>
                                    {t(IDENTITY_TAB_LABEL[option])}
                                </ComposeText>
                            </SegmentedButton.Label>
                        </SegmentedButton>
                    ))}
                </SingleChoiceSegmentedButtonRow>
            </MaterialHost>

            {/* Emoji have no keywords to search. Hidden, not unmounted, so the bar keeps its text. */}
            <View className={tab === "icons" ? "mx-4 mb-3" : "hidden"}>
                <SheetSearchBar
                    autoCapitalize="none"
                    onChangeText={setQuery}
                    placeholder={t("transaction.identity.searchIcons")}
                    value={query}
                />
            </View>

            {/* The photo tab has its own colour control. Over a keyboard, a small phone needs the room for results. */}
            {showsColorRail && tab !== "photo" && keyboardRoom === 0 ? (
                <SwatchRail onSelect={pickColor} selected={value.color} usedColors={usedColors} />
            ) : null}

            <View className="flex-1">{panel}</View>
        </View>
    );
}

function SwatchRail({
    selected,
    usedColors,
    onSelect,
}: {
    selected: string | null;
    usedColors: readonly string[];
    onSelect: (hex: string) => void;
}) {
    const t = useTranslation();
    return (
        <ScrollView
            className="mb-2 grow-0"
            contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}
            horizontal
            showsHorizontalScrollIndicator={false}
        >
            {CATEGORY_PALETTE.map((hex, index) => (
                <ColorSwatch
                    hex={hex}
                    hitSlop={SWATCH_SLOP}
                    key={hex}
                    label={t("transaction.identity.colorSwatch", {
                        position: index + 1,
                        total: CATEGORY_PALETTE.length,
                    })}
                    onPress={() => onSelect(hex)}
                    selected={selected === hex}
                    used={usedColors.includes(hex)}
                />
            ))}
        </ScrollView>
    );
}

/** Always laid out, so the colour row below does not jump as the lookup moves between states. */
function LinkStatusLine({ status }: { status: LinkStatus }) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const colors = useColors();
    const quiet = { color: m3.onSurfaceVariant, detail: null, icon: null, label: null };
    const failed = { color: m3.error, detail: null, icon: AlertCircleIcon };
    const { color, detail, icon, label } = (() => {
        switch (status.kind) {
            case "idle": {
                return quiet;
            }
            case "checking": {
                return { ...quiet, label: t("transaction.website.checking") };
            }
            case "found": {
                return {
                    color: colors.income,
                    detail: `· ${status.host}`,
                    icon: CheckmarkCircle02Icon,
                    label: t(LINK_FOUND_LABEL[status.source]),
                };
            }
            case "refused": {
                return { ...failed, label: t("transaction.identity.linkRefused", { platform: status.platform }) };
            }
            case "missing": {
                return { ...failed, label: t("transaction.website.missing") };
            }
            default: {
                const unhandled: never = status;
                return unhandled;
            }
        }
    })();
    return (
        <View accessibilityLiveRegion="polite" className="min-h-4 flex-row items-center gap-1.5 px-4 pt-1 pb-4">
            {icon === null ? null : <HugeiconsIcon color={color} icon={icon} size={14} strokeWidth={2} />}
            {label === null ? null : (
                <Text className="text-label font-sans-medium shrink" style={{ color }}>
                    {label}
                </Text>
            )}
            {detail === null ? null : (
                <Text className="text-label shrink font-sans" numberOfLines={1} style={{ color: m3.onSurfaceVariant }}>
                    {detail}
                </Text>
            )}
        </View>
    );
}

function PhotoPanel({
    uri,
    photoColor,
    failed,
    link,
    onPick,
    onColorChange,
}: {
    failed: boolean;
    link: ReturnType<typeof useLinkLogo>;
    uri: string | null;
    photoColor: string | null;
    onPick: () => void;
    onColorChange: (color: string) => void;
}) {
    const m3 = useMaterialColors();
    const t = useTranslation();
    let prompt = t(uri ? "transaction.identity.changePhotoPrompt" : "transaction.identity.selectPhotoPrompt");
    if (failed) {
        prompt = t("alerts.photo.failed");
    }
    return (
        <ScrollView
            contentContainerStyle={{ paddingBottom: 24, paddingHorizontal: SYMBOL_MARGIN, paddingTop: 6 }}
            keyboardShouldPersistTaps="handled"
        >
            <View className="items-center">
                <Pressable
                    accessibilityLabel={t(
                        uri ? "transaction.identity.changePhoto" : "transaction.identity.selectPhoto"
                    )}
                    accessibilityRole="button"
                    android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
                    className="bg-m3-surface-container-high items-center justify-center overflow-hidden"
                    onPress={onPick}
                    style={{ borderRadius: PHOTO_WELL_RADIUS, height: PHOTO_WELL, width: PHOTO_WELL }}
                >
                    {uri ? (
                        <Image contentFit="cover" source={{ uri }} style={{ height: PHOTO_WELL, width: PHOTO_WELL }} />
                    ) : (
                        <HugeiconsIcon color={m3.onSurfaceVariant} icon={Image01Icon} size={42} />
                    )}
                </Pressable>
                <Text
                    className="text-caption pt-2.5 pb-3 text-center font-sans"
                    style={{ color: failed ? m3.error : m3.onSurfaceVariant }}
                >
                    {prompt}
                </Text>
            </View>

            <OutlinedTextField
                autoCapitalize="none"
                autoCorrect={false}
                error={link.status.kind === "refused" || link.status.kind === "missing"}
                inputMode="url"
                label={t("transaction.identity.link")}
                onChangeText={link.change}
                onSubmitEditing={link.submit}
                returnKeyType="go"
                value={link.text}
            />
            <LinkStatusLine status={shownLinkStatus(link.status, uri)} />

            <View className="min-h-14 flex-row items-center gap-4">
                <View
                    className="border-m3-outline-variant size-6 rounded-full border"
                    style={{ backgroundColor: uri ? (photoColor ?? undefined) : undefined }}
                />
                <View className="flex-1">
                    <Text className="text-body font-sans" style={{ color: m3.onSurface }}>
                        {t("transaction.identity.autoDetected")}
                    </Text>
                    <Text className="text-caption font-sans" style={{ color: m3.onSurfaceVariant }}>
                        {t(uri ? "transaction.identity.primaryColor" : "transaction.identity.pickPhotoFirst")}
                    </Text>
                </View>
            </View>

            <View className="-mx-1 flex-row flex-wrap justify-center gap-2 pt-2">
                {CATEGORY_PALETTE.map((hex, index) => (
                    <ColorSwatch
                        hex={hex}
                        hitSlop={SWATCH_SLOP}
                        key={hex}
                        label={t("transaction.identity.colorSwatch", {
                            position: index + 1,
                            total: CATEGORY_PALETTE.length,
                        })}
                        onPress={() => onColorChange(hex)}
                        selected={photoColor === hex}
                    />
                ))}
            </View>
        </ScrollView>
    );
}
