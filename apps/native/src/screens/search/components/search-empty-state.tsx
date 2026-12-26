import { useRouter } from "expo-router";
import { Pressable } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { EmptyState } from "@/components/empty-state";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useTransactionCount } from "@/data/transactions";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

export function SearchEmptyState({ kind, query }: { kind: "idle" | "noResults"; query?: string }) {
    const idle = kind === "idle";
    const t = useTranslation();
    const router = useRouter();
    const colors = useColors();
    const count = useTransactionCount(useDatabase());
    const start = count === 0 && idle;
    const body = idle ? t("search.empty.idle.body") : t("search.empty.noResults.body", { query: query ?? "" });
    return (
        <EmptyState
            tier="takeover"
            className="w-full justify-start px-5 pt-12 pb-8"
            mark={
                <Svg width={92} height={92} viewBox="0 0 100 100" accessible={false}>
                    <Path d="M12 22L60 13L71 76L23 86Z" fill={colors.warning} />
                    <Path
                        d="M22 32L49 27M25 44L56 38M28 56L46 52"
                        stroke={colors.warningForeground}
                        strokeWidth={4}
                        strokeLinecap="round"
                    />
                    <Path d="M67 61L92 84" stroke={colors.foreground} strokeWidth={10} strokeLinecap="round" />
                    <Circle
                        cx={56}
                        cy={47}
                        r={23}
                        strokeWidth={7}
                        stroke={colors.tint}
                        fill={colors.background}
                        fillOpacity={0.6}
                    />
                </Svg>
            }
            title={idle ? t("search.empty.idle.title") : t("search.empty.noResults.title")}
            body={start ? t("search.empty.first") : body}
            action={
                start ? (
                    <Pressable
                        accessibilityRole="button"
                        className="min-h-12 justify-center active:opacity-60"
                        onPress={() => router.replace("/transactions/create")}
                    >
                        <Text className="text-tint text-body font-sans-bold">{t("log.start.add")}</Text>
                    </Pressable>
                ) : undefined
            }
        />
    );
}
