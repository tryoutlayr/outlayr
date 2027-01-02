import type { ReactNode } from "react";
import { View } from "react-native";

import { useArea } from "./area-context";
import { OutlayrLogo } from "./connection-logo";

const DOT = 5;

export interface ConnectedLogosProps {
    /** One logo at 56, or up to three at 44. */
    logos: readonly { id: string; logo: ReactNode }[];
}

/** What a page connects, some dots, and Outlayr's logo. Goes in an `AreaCentered`, whose caption says it in words. */
export function ConnectedLogos({ logos }: ConnectedLogosProps) {
    const { ink } = useArea();
    const single = logos.length === 1;
    const dots = single ? ["a", "b", "c"] : ["a", "b"];
    return (
        <View
            accessibilityElementsHidden
            className="flex-row items-center py-1"
            importantForAccessibility="no-hide-descendants"
            style={{ gap: single ? 13 : 9 }}
        >
            {logos.map(({ id, logo }) => (
                <View key={id}>{logo}</View>
            ))}
            <View className="flex-row items-center px-0.5" style={{ gap: DOT + 2 }}>
                {dots.map((dot) => (
                    <View
                        key={dot}
                        style={{ backgroundColor: ink, borderRadius: DOT / 2, height: DOT, opacity: 0.7, width: DOT }}
                    />
                ))}
            </View>
            <OutlayrLogo size={single ? 56 : 54} />
        </View>
    );
}
