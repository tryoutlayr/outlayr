import { roundMoney } from "@outlayr/money/round";
import { use, useState } from "react";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { AmountsHiddenContext, FlowFigure, intlDecimal } from "@/components/amount-text";
import { FontScaleCapContext, Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { amountHeroLength } from "@/domain/amount-hero-size";
import { amountDigits, amountParts, maskedAmount, symbolPrefix, withCurrencySymbol } from "@/domain/money";
import {
    LARGEST_TITLE_FONT_SCALE,
    useAccessibilityTextSize,
    useTitleLineHeight,
} from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";

import { useArea } from "./area-context";

const MINUS = "\u2212";
const AMOUNT_SIZE = 38;
/** Mean advance of a bold grouped figure, in em. A rolling figure reports no width before layout. */
const ADVANCE = 0.62;
/** Bold text this size counts as large, which is all the dimmed cents have the contrast for. */
const LARGE_TEXT = 18.67;
/** Keeps a 14pt caption under a 20pt title at its own cap. Under the smaller centred title it takes the title's. */
const LARGEST_CAPTION_FONT_SCALE = 2;

interface CaptionProps {
    centered?: boolean;
    children: string;
    largest?: number;
}

function Caption({ centered = false, children, largest }: CaptionProps) {
    const { ink } = useArea();
    const lineHeight = useTitleLineHeight(19);
    return (
        <Text
            className={centered ? "text-caption font-sans-semibold text-center" : "text-caption font-sans-semibold"}
            maxFontSizeMultiplier={largest}
            style={{ color: ink, lineHeight }}
        >
            {children}
        </Text>
    );
}

/** Text on the left, a picture at the right edge. The largest text sizes need that room, so the picture goes. */
function BesideArt({ art, children }: { art?: ReactNode; children: ReactNode }) {
    const largeText = useAccessibilityTextSize();
    return (
        <View className="flex-row items-end gap-3">
            <View className="flex-1">{children}</View>
            {art && !largeText ? (
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {art}
                </View>
            ) : null}
        </View>
    );
}

export interface AreaAmountProps {
    amount: number;
    art?: ReactNode;
    caption?: string;
    /** Currency code. */
    code: string;
    /** Defaults to the user's own setting. */
    showCents?: boolean;
}

/** One large figure with its cents dimmed. Its digits roll when it changes. */
export function AreaAmount({ amount, art, caption, code, showCents }: AreaAmountProps) {
    const t = useTranslation();
    const { cents, ground, ink } = useArea();
    const { language } = useLanguage();
    const { fontScale } = useWindowDimensions();
    const setting = useDisplaySettings().state.showCents;
    const hidden = use(AmountsHiddenContext);
    const [width, setWidth] = useState(0);
    const parts = amountParts(amount, code, showCents ?? setting, language);
    const sign = amount < 0 ? MINUS : "";
    const rounded = roundMoney(Math.abs(amount), parts.minorUnits);
    const characters = sign.length + parts.symbol.length + amountHeroLength(rounded, parts.minorUnits);
    const scale = Math.min(fontScale, LARGEST_TITLE_FONT_SCALE);
    const size = width === 0 ? AMOUNT_SIZE : Math.min(AMOUNT_SIZE, Math.floor(width / (characters * ADVANCE * scale)));
    return (
        <BesideArt art={art}>
            <View
                accessibilityLabel={
                    hidden ? t("log.amounts.hidden") : `${sign}${withCurrencySymbol(parts, amountDigits(parts))}`
                }
                accessible
                onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
            >
                {/* Each rolling figure is a stop of its own on Android. */}
                <View className="flex-row items-baseline" importantForAccessibility="no-hide-descendants">
                    <FontScaleCapContext value={LARGEST_TITLE_FONT_SCALE}>
                        <FlowFigure
                            className="font-sans-bold tabular-nums"
                            color={ink}
                            format={{ maximumFractionDigits: 0, useGrouping: true }}
                            locale={parts.locale}
                            prefix={hidden ? undefined : `${sign}${symbolPrefix(parts.symbol)}`}
                            size={hidden ? AMOUNT_SIZE : size}
                            text={hidden ? maskedAmount(code) : undefined}
                            value={Math.trunc(rounded)}
                        />
                        {!hidden && parts.fraction ? (
                            <FlowFigure
                                className="font-sans-bold tabular-nums"
                                color={size * scale < LARGE_TEXT ? ink : cents}
                                flush
                                format={{ minimumIntegerDigits: parts.minorUnits, useGrouping: false }}
                                locale={parts.locale}
                                prefix={intlDecimal(parts.locale.tag)}
                                size={size}
                                value={Number(parts.fraction)}
                            />
                        ) : null}
                    </FontScaleCapContext>
                </View>
            </View>
            {caption ? (
                // Rolling digits fade out past their own line, so the caption covers what reaches it.
                <View style={{ backgroundColor: ground }}>
                    <Caption largest={LARGEST_CAPTION_FONT_SCALE}>{caption}</Caption>
                </View>
            ) : null}
        </BesideArt>
    );
}

export interface AreaPictureProps {
    art?: ReactNode;
    caption?: string;
    /** The title at 24 or 20pt. `large` on the account area, `small` on the rest. */
    size?: "large" | "small";
    title: string;
}

/** A short statement beside a picture. */
export function AreaPicture({ art, caption, size, title }: AreaPictureProps) {
    const { area, ink } = useArea();
    const large = (size ?? (area === "account" ? "large" : "small")) === "large";
    const lineHeight = useTitleLineHeight(large ? 32 : 26);
    return (
        <BesideArt art={art}>
            <Text
                accessibilityRole="header"
                className={large ? "font-sans-bold text-2xl" : "font-sans-bold text-title"}
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                style={{ color: ink, lineHeight }}
            >
                {title}
            </Text>
            {caption ? <Caption largest={LARGEST_CAPTION_FONT_SCALE}>{caption}</Caption> : null}
        </BesideArt>
    );
}

export interface AreaCenteredProps {
    caption?: string;
    /** The picture, above the words. */
    children?: ReactNode;
    title?: string;
}

/** A picture over one centred line. */
export function AreaCentered({ caption, children, title }: AreaCenteredProps) {
    const { ink } = useArea();
    const lineHeight = useTitleLineHeight(22);
    return (
        <View className="items-center gap-2">
            {children}
            {title || caption ? (
                <View className="gap-0.5">
                    {title ? (
                        <Text
                            accessibilityRole="header"
                            className="text-body font-sans-bold text-center"
                            maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                            style={{ color: ink, lineHeight }}
                        >
                            {title}
                        </Text>
                    ) : null}
                    {caption ? (
                        <Caption centered largest={title ? LARGEST_TITLE_FONT_SCALE : undefined}>
                            {caption}
                        </Caption>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}
