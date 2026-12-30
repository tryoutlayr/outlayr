import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import MoreHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/MoreHorizontalIcon";
import ScanIcon from "@hugeicons-pro/core-stroke-rounded/ScanIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { ActionMenu } from "@/components/action-menu";
import { Ori } from "@/components/ori";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { DICTATE } from "@/components/use-log-add-button";
import { useEntryMenu } from "@/components/use-log-add-menu";
import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";
import { ORI_FROM_ADD } from "@/domain/ori-open";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

const ACTION_SIZE = 22;
/** Any larger and the four labels no longer share one line on a small phone. */
const ACTION_TEXT_SCALE = 1.2;

function Action({
    compact,
    icon,
    label,
    onPress,
}: {
    compact: boolean;
    icon: ReactNode;
    label: string;
    onPress?: () => void;
}) {
    const content = (
        <>
            <View className="h-7 justify-center">{icon}</View>
            <Text
                className="text-foreground font-sans-medium text-center text-[14px]"
                maxFontSizeMultiplier={ACTION_TEXT_SCALE}
                numberOfLines={1}
            >
                {label}
            </Text>
        </>
    );
    // As wide as its label: in equal cells "Pregunta a Ori" wraps and its icon leaves the others' line.
    const style = cn("min-w-12 items-center justify-center gap-1", !compact && "min-h-16 py-1");
    return onPress ? (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            className={cn(style, "active:opacity-60")}
            onPress={onPress}
        >
            {content}
        </Pressable>
    ) : (
        <View accessibilityLabel={label} accessibilityRole="button" className={style}>
            {content}
        </View>
    );
}

export function EntryActions({ compact, width }: { compact: boolean; width: number }) {
    const t = useTranslation();
    const router = useRouter();
    // Shown before consent is answered: her screen asks for it, along with sign-in and the paywall.
    const ori = useAiConsent(useDatabase()) !== "declined";
    const menu = useEntryMenu();
    const { foreground } = useColors();
    // Replacing the route lets the form's discard guard protect a draft, and leaves the Log under the capture.
    return (
        <View className="border-separator flex-row justify-between border-b pb-2" style={{ width }}>
            {ori ? (
                <Action
                    compact={compact}
                    icon={<Ori pose="happy" size={ACTION_SIZE} />}
                    label={t("log.add.askOri")}
                    onPress={() => router.replace(ORI_FROM_ADD)}
                />
            ) : null}
            <Action
                compact={compact}
                icon={<HugeiconsIcon icon={ScanIcon} color={foreground} size={ACTION_SIZE} />}
                label={t("log.add.receipt")}
                onPress={() => router.replace("/transactions/scan")}
            />
            <Action
                compact={compact}
                icon={<HugeiconsIcon icon={Mic01Icon} color={foreground} size={ACTION_SIZE} />}
                label={t("log.add.dictate")}
                onPress={() => router.replace(DICTATE)}
            />
            <ActionMenu items={menu} press="tap">
                <Action
                    compact={compact}
                    icon={<HugeiconsIcon icon={MoreHorizontalIcon} color={foreground} size={ACTION_SIZE} />}
                    label={t("log.add.keypadMore")}
                />
            </ActionMenu>
        </View>
    );
}
