import { use } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";

import { AmountsHiddenContext } from "@/components/amount-text";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { amountParts, maskedAmount, withCurrencySymbol } from "@/domain/money";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage } from "@/i18n/context";

import { useArea } from "./area-context";

const MINUS = "\u2212";
const AMOUNT_SIZE = 38;
const AMOUNT_TRACKING = -1.5;

function Caption({ centered = false, children }: { centered?: boolean; children: string }) {
    const { ink } = useArea();
    return (
        <Text
            className={centered ? "text-caption font-sans-semibold text-center" : "text-caption font-sans-semibold"}
            style={{ color: ink }}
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

/** One large figure with its cents dimmed. */
export function AreaAmount({ amount, art, caption, code, showCents }: AreaAmountProps) {
    const { cents, ink } = useArea();
    const { language } = useLanguage();
    const setting = useDisplaySettings().state.showCents;
    const hidden = use(AmountsHiddenContext);
    const parts = amountParts(amount, code, showCents ?? setting, language);
    const units = `${amount < 0 ? MINUS : ""}${withCurrencySymbol(parts, parts.integer)}`;
    return (
        <BesideArt art={art}>
            <Text
                adjustsFontSizeToFit
                className="font-sans-bold tabular-nums"
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                numberOfLines={1}
                style={{ color: ink, fontSize: AMOUNT_SIZE, letterSpacing: AMOUNT_TRACKING }}
            >
                {hidden ? maskedAmount(code) : units}
                {!hidden && parts.fraction ? (
                    <Text className="font-sans-bold" style={{ color: cents }}>
                        {parts.locale.decimal}
                        {parts.fraction}
                    </Text>
                ) : null}
            </Text>
            {caption ? <Caption>{caption}</Caption> : null}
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
    return (
        <BesideArt art={art}>
            <Text
                className={large ? "font-sans-bold text-2xl" : "font-sans-bold text-title"}
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                style={{ color: ink }}
            >
                {title}
            </Text>
            {caption ? <Caption>{caption}</Caption> : null}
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
    return (
        <View className="items-center gap-2">
            {children}
            {title || caption ? (
                <View className="gap-0.5">
                    {title ? (
                        <Text className="text-body font-sans-bold text-center" style={{ color: ink }}>
                            {title}
                        </Text>
                    ) : null}
                    {caption ? <Caption centered>{caption}</Caption> : null}
                </View>
            ) : null}
        </View>
    );
}
