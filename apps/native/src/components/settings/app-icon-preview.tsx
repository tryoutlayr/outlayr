import Constants from "expo-constants";
import { Platform, View } from "react-native";

import arepaPreview from "@/assets/images/app-icon-previews/arepa.png";
import balloonPreview from "@/assets/images/app-icon-previews/balloon.png";
import classicPreview from "@/assets/images/app-icon-previews/classic.png";
import coffeePreview from "@/assets/images/app-icon-previews/coffee.png";
import defaultPreview from "@/assets/images/app-icon-previews/default.png";
import embossPreview from "@/assets/images/app-icon-previews/emboss.png";
import hairlinePreview from "@/assets/images/app-icon-previews/hairline.png";
import inkPreview from "@/assets/images/app-icon-previews/ink.png";
import monoPreview from "@/assets/images/app-icon-previews/mono.png";
import oriAstronautPreview from "@/assets/images/app-icon-previews/ori-astronaut.png";
import oriCoinPreview from "@/assets/images/app-icon-previews/ori-coin.png";
import oriHolidayPreview from "@/assets/images/app-icon-previews/ori-holiday.png";
import oriMacawPreview from "@/assets/images/app-icon-previews/ori-macaw.png";
import oriNapPreview from "@/assets/images/app-icon-previews/ori-nap.png";
import oriPeekPreview from "@/assets/images/app-icon-previews/ori-peek.png";
import oriShadesPreview from "@/assets/images/app-icon-previews/ori-shades.png";
import oriPreview from "@/assets/images/app-icon-previews/ori.png";
import piggyPreview from "@/assets/images/app-icon-previews/piggy.png";
import planetPreview from "@/assets/images/app-icon-previews/planet.png";
import receiptPreview from "@/assets/images/app-icon-previews/receipt.png";
import sushiPreview from "@/assets/images/app-icon-previews/sushi.png";
import testingPreview from "@/assets/images/app-icon-previews/testing.png";
import { Image } from "@/components/styled";
import { RELEASE_PRIMARY_ICON } from "@/domain/app-icons";
import type { AppIconSlug } from "@/domain/app-icons";

const PREVIEW = {
    arepa: arepaPreview,
    balloon: balloonPreview,
    classic: classicPreview,
    coffee: coffeePreview,
    default: defaultPreview,
    emboss: embossPreview,
    hairline: hairlinePreview,
    ink: inkPreview,
    mono: monoPreview,
    ori: oriPreview,
    "ori-astronaut": oriAstronautPreview,
    "ori-coin": oriCoinPreview,
    "ori-holiday": oriHolidayPreview,
    "ori-macaw": oriMacawPreview,
    "ori-nap": oriNapPreview,
    "ori-peek": oriPeekPreview,
    "ori-shades": oriShadesPreview,
    piggy: piggyPreview,
    planet: planetPreview,
    receipt: receiptPreview,
    sushi: sushiPreview,
} satisfies Record<AppIconSlug, number>;

/** How much of its side an icon's corner takes, as the files themselves are cut. */
const CORNER = 229 / 1024;

// SAFETY: `extra` is an open record, and absence folds into null on the same line.
export const PRIMARY_ICON = (Constants.expoConfig?.extra?.primaryAppIcon as string | undefined) ?? null;

/** Only the iOS primary changes with the build: a test build's is the blueprint. */
const PRIMARY_PREVIEW =
    Platform.OS === "android" || PRIMARY_ICON === RELEASE_PRIMARY_ICON ? defaultPreview : testingPreview;

/** Up to 56pt, the size of the files. */
export function AppIconPreview({ size, slug }: { size: number; slug: AppIconSlug }) {
    const borderRadius = size * CORNER;
    return (
        <View className="bg-surface-secondary overflow-hidden" style={{ borderRadius, height: size, width: size }}>
            <Image
                accessible={false}
                contentFit="contain"
                source={slug === "default" ? PRIMARY_PREVIEW : PREVIEW[slug]}
                style={{ height: size, width: size }}
            />
            {/* The pale icons would melt into the page, and the dark ones into the dark theme. */}
            <View className="border-separator absolute inset-0 border" pointerEvents="none" style={{ borderRadius }} />
        </View>
    );
}
