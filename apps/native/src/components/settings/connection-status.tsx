import { View } from "react-native";

import { Text } from "@/components/text";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

export type ConnectionState = "active" | "ended" | "expired" | "paused";

const STATES = {
    active: { color: "income", dot: true, label: "settings.hub.state.active" },
    ended: { color: "muted", dot: true, label: "common.off" },
    expired: { color: "danger", dot: false, label: "settings.hub.state.reconnect" },
    paused: { color: "muted", dot: true, label: "settings.hub.state.paused" },
} as const satisfies Record<ConnectionState, { color: string; dot: boolean; label: TranslationKey }>;

/** A connection's state in one or two words. An expired one names the way out instead. */
export function ConnectionStatus({ state }: { state: ConnectionState }) {
    const colors = useColors();
    const t = useTranslation();
    const { dot, label, color: name } = STATES[state];
    const color = colors[name];
    return (
        <View className="shrink-0 flex-row items-center gap-1.5">
            {dot ? <View className="size-1.75 rounded-full" style={{ backgroundColor: color }} /> : null}
            <Text className="text-caption font-sans-semibold" style={{ color }}>
                {t(label)}
            </Text>
        </View>
    );
}
