import { Host } from "@expo/ui";
import {
    ColorPicker,
    HStack,
    Picker,
    RNHostView,
    ScrollView,
    Spacer,
    Image as SwiftImage,
    Text as SwiftText,
    VStack,
} from "@expo/ui/swift-ui";
import {
    background,
    fixedSize,
    font,
    foregroundStyle,
    frame,
    labelsHidden,
    lineLimit,
    multilineTextAlignment,
    padding,
    pickerStyle,
    scrollDismissesKeyboard,
    tag,
    textCase,
} from "@expo/ui/swift-ui/modifiers";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Link01Icon from "@hugeicons-pro/core-stroke-rounded/Link01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { SymbolView } from "expo-symbols";
import { InputGroup } from "panelui-native/components/input-group";
import { useState } from "react";
import type { ReactNode } from "react";
import { PlatformColor, Pressable, useWindowDimensions, View } from "react-native";
import { useCSSVariable } from "uniwind";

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
import { SheetSearchBar } from "@/components/settings/sheet-search-bar";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useIdentityPickerActions } from "@/components/use-identity-picker-actions";
import { LINK_FOUND_LABEL, shownLinkStatus } from "@/components/use-link-logo";
import type { LinkStatus, useLinkLogo } from "@/components/use-link-logo";
import { CATEGORY_PALETTE } from "@/data/categories-core";
import { CATEGORY_EMOJI_GROUPS, CATEGORY_ICON_GROUPS, iconKeysMatching } from "@/domain/category-icon-catalog";
import { useTranslation } from "@/i18n/context";
import { chunkRows } from "@/lib/chunk";
import { outline } from "@/lib/swift-ui-geometry";
import { useHaptics } from "@/lib/use-haptics";
import { useScreenSize } from "@/navigation/screen-frame";
import { pickLibraryPhotoCommand } from "@/state/identity-commands";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

export { CATEGORY_TABS, TRANSACTION_TABS } from "@/components/identity-picker-shared";

const SECONDARY_LABEL = PlatformColor("secondaryLabel");
const CARD_OUTLINE = outline.roundedRectangle({
    cornerRadius: 14,
    roundedCornerStyle: "continuous",
});

const GLYPH_CARD_OUTLINE = outline.roundedRectangle({
    cornerRadius: SYMBOL_CARD_RADIUS,
    roundedCornerStyle: "continuous",
});

const GROUP_TITLE = font({
    design: "rounded",
    textStyle: "footnote",
    weight: "bold",
});
const SECTION_LABEL = font({
    design: "rounded",
    textStyle: "caption",
    weight: "semibold",
});
const EMPTY_TEXT = font({ design: "rounded", textStyle: "subheadline" });
const SUBHEADLINE = font({ design: "rounded", textStyle: "subheadline" });
const CAPTION2 = font({ design: "rounded", textStyle: "caption2" });
const FOOTNOTE = font({ design: "rounded", textStyle: "footnote", weight: "medium" });
const FOOTNOTE_STRONG = font({ design: "rounded", textStyle: "footnote", weight: "semibold" });

/** App-icon squircle for the photo well (radius ≈ 0.226 · size, matching the hero). */
const PHOTO_WELL = 132;
const PHOTO_WELL_RADIUS = 30;

const NO_USED_COLORS: string[] = [];

/** Picks apply as they are made, so the header's check only closes the sheet. */
export function IdentityPickerHost({
    value,
    onChange,
    tabs = TRANSACTION_TABS,
    usedColors = NO_USED_COLORS,
    showsColorRail = true,
    onDone,
    onLinkedWebsite,
}: IdentityPickerContentProps) {
    const { width } = useScreenSize();
    const t = useTranslation();
    const iconCells = iconGrid(width, useWindowDimensions().fontScale);
    const emojiCells = emojiGrid(width);
    const [tab, setTab] = useState<IdentityTab>(() => initialIdentityTab(value, tabs));
    const [query, setQuery] = useState("");
    const haptics = useHaptics();
    const { labelFor, link, photoFailed, pickColor, pickPhoto } = useIdentityPickerActions(
        { value, onChange, onLinkedWebsite },
        pickLibraryPhotoCommand,
        t,
        haptics
    );

    const searching = query.trim() !== "";

    const searchResults = searching ? iconKeysMatching(query, labelFor) : [];

    const colors = useColors();

    const pickEmoji = (emoji: string) => {
        haptics("selection");
        link.drop();
        onChange(withEmoji(value, emoji));
    };
    const pickIcon = (icon: string) => {
        haptics("selection");
        link.drop();
        onChange(withIcon(value, icon));
    };

    let panel: ReactNode;
    if (tab === "photo") {
        panel = (
            <PhotoPanel
                failed={photoFailed}
                link={link}
                onColorChange={(color) => onChange({ ...value, photoColor: color })}
                onPick={pickPhoto}
                photoColor={value.photoColor}
                uri={value.photoUri}
            />
        );
    } else if (tab === "emoji") {
        panel = (
            <VStack alignment="leading" modifiers={[padding({ bottom: 24, horizontal: SYMBOL_MARGIN })]} spacing={12}>
                {CATEGORY_EMOJI_GROUPS.map((group) => (
                    <VStack alignment="leading" key={group.titleKey} spacing={0}>
                        <GroupHeader title={t(group.titleKey)} />
                        <EmojiRows
                            cell={emojiCells.cell}
                            columns={emojiCells.columns}
                            emojis={group.emoji}
                            onSelect={pickEmoji}
                            selectedEmoji={value.emoji ?? ""}
                        />
                    </VStack>
                ))}
            </VStack>
        );
    } else if (searching && searchResults.length === 0) {
        panel = (
            <VStack modifiers={[padding({ top: 60 })]}>
                <SwiftText modifiers={[EMPTY_TEXT, foregroundStyle(SECONDARY_LABEL)]}>
                    {t("transaction.identity.noIcons")}
                </SwiftText>
            </VStack>
        );
    } else if (searching) {
        panel = (
            <VStack alignment="leading" modifiers={[padding({ bottom: 24, horizontal: SYMBOL_MARGIN, top: 4 })]}>
                <IconRows
                    cell={iconCells.cell}
                    columns={iconCells.columns}
                    keys={searchResults}
                    labelFor={labelFor}
                    onSelect={pickIcon}
                    selectedIcon={value.icon ?? ""}
                />
            </VStack>
        );
    } else {
        panel = (
            <VStack alignment="leading" modifiers={[padding({ bottom: 24, horizontal: SYMBOL_MARGIN })]} spacing={12}>
                {CATEGORY_ICON_GROUPS.map((group) => (
                    <VStack alignment="leading" key={group.titleKey} spacing={0}>
                        <GroupHeader title={t(group.titleKey)} />
                        <IconRows
                            cell={iconCells.cell}
                            columns={iconCells.columns}
                            keys={group.keys}
                            labelFor={labelFor}
                            onSelect={pickIcon}
                            selectedIcon={value.icon ?? ""}
                        />
                    </VStack>
                ))}
            </VStack>
        );
    }

    return (
        <>
            {/* The emoji palette has no keywords to search against. */}
            {tab === "icons" ? (
                <SheetSearchBar
                    autoCapitalize="none"
                    onChangeText={setQuery}
                    placeholder={t("transaction.identity.searchIcons")}
                    value={query}
                />
            ) : null}
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button accessibilityLabel={t("common.done")} onPress={onDone}>
                    <Stack.Toolbar.Icon {...toolbarIcon("done")} />
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <Host style={{ flex: 1 }}>
                <VStack modifiers={[background(colors.groupedBackground)]} spacing={0}>
                    <Picker
                        modifiers={[pickerStyle("segmented"), padding({ bottom: 12, horizontal: 20, top: 8 })]}
                        // SAFETY: the picker reports an index into the options this component
                        // renders, which are exactly `IdentityTab`'s members.
                        onSelectionChange={(next) => setTab(next as IdentityTab)}
                        selection={tab}
                    >
                        {tabs.map((option) => (
                            <SwiftText key={option} modifiers={[tag(option)]}>
                                {t(IDENTITY_TAB_LABEL[option])}
                            </SwiftText>
                        ))}
                    </Picker>

                    {/* The photo tab has its own colour control. */}
                    {showsColorRail && tab !== "photo" ? (
                        <ColorRail onSelect={pickColor} selected={value.color} usedColors={usedColors} />
                    ) : null}

                    {/* Dragging the glyphs also puts the search keyboard away. */}
                    <ScrollView modifiers={[scrollDismissesKeyboard("immediately")]} showsIndicators={false}>
                        {panel}
                    </ScrollView>
                </VStack>
            </Host>
        </>
    );
}

/** Not pinned: @expo/ui's ScrollView has no `pinnedViews` equivalent. */
function GroupHeader({ title }: { title: string }) {
    return (
        <SwiftText modifiers={[GROUP_TITLE, foregroundStyle(SECONDARY_LABEL), padding({ bottom: 8, horizontal: 4 })]}>
            {title}
        </SwiftText>
    );
}

function GlyphCard({ children }: { children: ReactNode }) {
    const card = useCSSVariable("--settings-card");
    return (
        <VStack
            alignment="leading"
            modifiers={[
                padding({ all: SYMBOL_CARD_PADDING }),
                frame({ alignment: "leading", maxWidth: Infinity }),
                background(String(card), GLYPH_CARD_OUTLINE),
            ]}
            spacing={SYMBOL_GAP}
        >
            {children}
        </VStack>
    );
}

function IconRows({
    keys,
    selectedIcon,
    cell,
    columns,
    labelFor,
    onSelect,
}: {
    keys: readonly string[];
    selectedIcon: string;
    cell: number;
    columns: number;
    labelFor: (key: string) => string;
    onSelect: (key: string) => void;
}) {
    return (
        <GlyphCard>
            {chunkRows(keys, columns).map((row, index) => (
                <HStack alignment="top" key={String(index)} spacing={SYMBOL_GAP}>
                    {row.map((key) => (
                        <RNHostView key={key} matchContents>
                            <SymbolIconCell
                                iconKey={key}
                                label={labelFor(key)}
                                onPress={() => onSelect(key)}
                                selected={key === selectedIcon}
                                size={cell}
                            />
                        </RNHostView>
                    ))}
                </HStack>
            ))}
        </GlyphCard>
    );
}

function EmojiRows({
    emojis,
    selectedEmoji,
    cell,
    columns,
    onSelect,
}: {
    emojis: readonly string[];
    selectedEmoji: string;
    cell: number;
    columns: number;
    onSelect: (emoji: string) => void;
}) {
    return (
        <GlyphCard>
            {chunkRows(emojis, columns).map((row, index) => (
                <HStack key={String(index)} spacing={SYMBOL_GAP}>
                    {row.map((emoji) => (
                        <RNHostView key={emoji} matchContents>
                            <SymbolEmojiCell
                                emoji={emoji}
                                onPress={() => onSelect(emoji)}
                                selected={emoji === selectedEmoji}
                                size={cell}
                            />
                        </RNHostView>
                    ))}
                </HStack>
            ))}
        </GlyphCard>
    );
}

function ColorRail({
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
        <ScrollView axes="horizontal" modifiers={[padding({ bottom: 8 })]} showsIndicators={false}>
            <HStack modifiers={[padding({ horizontal: 20 })]} spacing={12}>
                {CATEGORY_PALETTE.map((hex, index) => (
                    <RNHostView key={hex} matchContents>
                        <ColorSwatch
                            hex={hex}
                            label={t("transaction.identity.colorSwatch", {
                                position: index + 1,
                                total: CATEGORY_PALETTE.length,
                            })}
                            onPress={() => onSelect(hex)}
                            selected={selected === hex}
                            used={usedColors.includes(hex)}
                        />
                    </RNHostView>
                ))}
                {/* Bare on purpose: the wheel streams a colour per finger move and would buzz the whole drag. */}
                <ColorPicker
                    label={t("transaction.identity.color")}
                    modifiers={[labelsHidden(), fixedSize()]}
                    onSelectionChange={onSelect}
                    selection={selected ?? CATEGORY_PALETTE[0]}
                />
            </HStack>
        </ScrollView>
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
    const colors = useColors();
    const t = useTranslation();
    return (
        <VStack modifiers={[padding({ bottom: 24, horizontal: SYMBOL_MARGIN, top: 6 })]} spacing={0}>
            <RNHostView matchContents>
                <PhotoWell colors={colors} onPress={onPick} uri={uri} />
            </RNHostView>

            <SwiftText
                modifiers={[
                    SUBHEADLINE,
                    foregroundStyle(failed ? colors.danger : SECONDARY_LABEL),
                    multilineTextAlignment("center"),
                    padding({ bottom: 12, top: 10 }),
                ]}
            >
                {failed
                    ? t("alerts.photo.failed")
                    : t(uri ? "transaction.identity.changePhotoPrompt" : "transaction.identity.selectPhotoPrompt")}
            </SwiftText>

            <RNHostView matchContents={{ vertical: true }}>
                <LinkField link={link} />
            </RNHostView>

            <LinkStatusLine status={shownLinkStatus(link.status, uri)} />

            <VStack alignment="leading" spacing={8}>
                <SwiftText modifiers={[SECTION_LABEL, textCase("uppercase"), foregroundStyle(SECONDARY_LABEL)]}>
                    {t("transaction.identity.color")}
                </SwiftText>

                <HStack
                    modifiers={[padding({ horizontal: 15, vertical: 13 }), background(colors.surface, CARD_OUTLINE)]}
                    spacing={12}
                >
                    <SwiftImage
                        color={uri ? colors.income : withAlpha(colors.muted, 0.35)}
                        size={14}
                        systemName="checkmark"
                    />
                    <VStack alignment="leading" spacing={1}>
                        <SwiftText modifiers={[SUBHEADLINE]}>{t("transaction.identity.autoDetected")}</SwiftText>
                        <SwiftText modifiers={[CAPTION2, foregroundStyle(SECONDARY_LABEL)]}>
                            {t(uri ? "transaction.identity.primaryColor" : "transaction.identity.pickPhotoFirst")}
                        </SwiftText>
                    </VStack>
                    <Spacer />
                    <ColorPicker
                        label=""
                        modifiers={[labelsHidden(), fixedSize()]}
                        onSelectionChange={onColorChange}
                        selection={photoColor ?? CATEGORY_PALETTE[0]}
                    />
                </HStack>
            </VStack>
        </VStack>
    );
}

function LinkField({ link }: { link: ReturnType<typeof useLinkLogo> }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View>
            <InputGroup>
                <InputGroup.Prefix className="px-2.5" isDecorative>
                    <HugeiconsIcon color={colors.muted} icon={Link01Icon} size={16} strokeWidth={2} />
                </InputGroup.Prefix>
                <InputGroup.Input
                    accessibilityLabel={t("transaction.identity.link")}
                    autoCapitalize="none"
                    autoCorrect={false}
                    clearButtonMode="never"
                    keyboardType="url"
                    onChangeText={link.change}
                    onSubmitEditing={link.submit}
                    placeholder={t("transaction.identity.link")}
                    returnKeyType="go"
                    size="sm"
                    textContentType="URL"
                    value={link.text}
                />
                {link.text === "" ? null : (
                    <InputGroup.Suffix className="px-2.5">
                        <Pressable
                            accessibilityLabel={t("transaction.identity.linkClear")}
                            accessibilityRole="button"
                            hitSlop={{ bottom: 15, left: 10, right: 12, top: 15 }}
                            onPress={link.clear}
                        >
                            <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={15} strokeWidth={2} />
                        </Pressable>
                    </InputGroup.Suffix>
                )}
            </InputGroup>
        </View>
    );
}

/** Always laid out, so the colour row below does not jump as the lookup moves between states. */
function LinkStatusLine({ status }: { status: LinkStatus }) {
    const t = useTranslation();
    const colors = useColors();
    let line: ReactNode = null;
    if (status.kind === "checking") {
        line = (
            <SwiftText modifiers={[FOOTNOTE, foregroundStyle(SECONDARY_LABEL)]}>
                {t("transaction.website.checking")}
            </SwiftText>
        );
    } else if (status.kind === "found") {
        line = (
            <HStack spacing={6}>
                <SwiftImage color={colors.income} size={15} systemName="checkmark.circle.fill" />
                <SwiftText modifiers={[FOOTNOTE_STRONG, foregroundStyle(colors.income)]}>
                    {t(LINK_FOUND_LABEL[status.source])}
                </SwiftText>
                <SwiftText modifiers={[FOOTNOTE, foregroundStyle(SECONDARY_LABEL), lineLimit(1)]}>
                    {`· ${status.host}`}
                </SwiftText>
            </HStack>
        );
    } else if (status.kind === "refused" || status.kind === "missing") {
        line = (
            <HStack spacing={6}>
                <SwiftImage color={colors.danger} size={15} systemName="exclamationmark.circle" />
                <SwiftText modifiers={[FOOTNOTE, foregroundStyle(colors.danger)]}>
                    {status.kind === "refused"
                        ? t("transaction.identity.linkRefused", { platform: status.platform })
                        : t("transaction.website.missing")}
                </SwiftText>
            </HStack>
        );
    }
    return (
        <HStack modifiers={[frame({ alignment: "leading", minHeight: 18 }), padding({ bottom: 22, top: 8 })]}>
            {line ?? <Spacer />}
        </HStack>
    );
}

function PhotoWell({
    uri,
    colors,
    onPress,
}: {
    uri: string | null;
    colors: ReturnType<typeof useColors>;
    onPress: () => void;
}) {
    const t = useTranslation();
    return (
        <Pressable
            accessibilityLabel={t(uri ? "transaction.identity.changePhoto" : "transaction.identity.selectPhoto")}
            accessibilityRole="button"
            onPress={onPress}
            style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: withAlpha(colors.muted, 0.12),
                borderRadius: PHOTO_WELL_RADIUS,
                height: PHOTO_WELL,
                justifyContent: "center",
                opacity: pressed ? 0.8 : 1,
                overflow: "hidden",
                width: PHOTO_WELL,
            })}
        >
            {uri ? (
                <Image contentFit="cover" source={{ uri }} style={{ height: PHOTO_WELL, width: PHOTO_WELL }} />
            ) : (
                <SymbolView name="photo" size={42} tintColor={colors.muted} type="monochrome" />
            )}
        </Pressable>
    );
}
