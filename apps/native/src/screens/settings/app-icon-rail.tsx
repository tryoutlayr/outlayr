import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Pressable, ScrollView, View } from "react-native";

import { AppIconPreview } from "@/components/settings/app-icon-preview";
import { Text } from "@/components/text";
import { APP_ICONS, appIconLabel } from "@/domain/app-icons";
import type { AppIconSlug } from "@/domain/app-icons";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import type { AppIconControl } from "@/lib/app-icon";
import { usePageRouter } from "@/navigation/page-router";
import { CARDS_WIDTH, useReadableGutter } from "@/navigation/screen-frame";
import { useColors } from "@/theme/use-colors";

const ICON = 54;
/** The ring's 2pt and the gap inside it. */
const RING_INSET = 4.5;

/** Shown before the rest, which follow in the page's order. */
const FIRST: readonly AppIconSlug[] = [
    "default",
    "classic",
    "ink",
    "ori",
    "ori-macaw",
    "ori-shades",
    "ori-astronaut",
    "planet",
    "piggy",
    "coffee",
    "arepa",
    "sushi",
    "receipt",
];

const RAIL = [
    ...FIRST.flatMap((slug) => APP_ICONS.filter((icon) => icon.slug === slug)),
    ...APP_ICONS.filter((icon) => !FIRST.includes(icon.slug)),
];

/** Every icon in one row that scrolls past the page's edges. Its title opens the page with their names. */
export function AppIconRail({ active, choose }: AppIconControl) {
    const router = usePageRouter();
    const t = useTranslation();
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const gutter = useReadableGutter(16, CARDS_WIDTH);
    const title = t("settings.row.appIcon");
    const label = t(appIconLabel(active));
    return (
        <View className="pb-2.5">
            <Pressable
                accessibilityLabel={`${title}, ${label}`}
                accessibilityRole="button"
                className="-mt-2.5 -mb-1.5 min-h-11 flex-row flex-wrap content-center items-center justify-between gap-x-3 px-1 active:opacity-60"
                onPress={() => router.push("/settings/app-icon")}
            >
                <Text className="text-caption font-sans-bold text-muted">{title}</Text>
                <View className="shrink flex-row items-center gap-1.5">
                    <Text className="text-caption text-muted shrink" numberOfLines={largeText ? undefined : 1}>
                        {label}
                    </Text>
                    <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                </View>
            </Pressable>
            <ScrollView
                accessibilityLabel={title}
                accessibilityRole="radiogroup"
                contentContainerClassName="gap-[9px] py-[5px]"
                contentContainerStyle={{ paddingHorizontal: gutter + 4 }}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -gutter }}
            >
                {RAIL.map((icon) => {
                    const selected = icon.name === active;
                    return (
                        <Pressable
                            accessibilityLabel={t(icon.label)}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: selected }}
                            className="active:opacity-60"
                            key={icon.slug}
                            onPress={() => choose(icon.name)}
                        >
                            <AppIconPreview size={ICON} slug={icon.slug} />
                            {selected ? (
                                <View
                                    className="border-tint absolute rounded-[16.5px] border-2"
                                    pointerEvents="none"
                                    style={{
                                        bottom: -RING_INSET,
                                        left: -RING_INSET,
                                        right: -RING_INSET,
                                        top: -RING_INSET,
                                    }}
                                />
                            ) : null}
                        </Pressable>
                    );
                })}
            </ScrollView>
        </View>
    );
}
