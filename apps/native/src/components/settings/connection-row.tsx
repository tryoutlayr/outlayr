import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { RowShell } from "@/components/list/row-shell";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useColors } from "@/theme/use-colors";

import { ConnectionStatus } from "./connection-status";
import type { ConnectionState } from "./connection-status";

/** A connection's logo at the head of its row. */
export const CONNECTION_ROW_LOGO = 31;

export interface ConnectionRowProps {
    detail?: string;
    /** At `CONNECTION_ROW_LOGO`. */
    logo: ReactNode;
    onPress: () => void;
    state: ConnectionState;
    title: string;
}

/** Something connected to Outlayr and how it is doing. Goes in a `SettingsCard`. */
export function ConnectionRow({ detail, logo, onPress, state, title }: ConnectionRowProps) {
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const status = <ConnectionStatus state={state} />;
    return (
        <Pressable accessibilityRole="button" className="active:opacity-60" onPress={onPress}>
            <RowShell below={largeText ? status : undefined} detail={detail} leading={logo} title={title}>
                <View className="flex-row items-center gap-1.5">
                    {largeText ? null : status}
                    <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                </View>
            </RowShell>
        </Pressable>
    );
}
