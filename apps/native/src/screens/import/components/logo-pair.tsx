import { StyleSheet, View } from "react-native";

import { OutlayrMark } from "@/components/outlayr-mark";
import { useColors } from "@/theme/use-colors";

import { ICON_CORNER, SourceLogo } from "./parts";
import type { ImportSource } from "./parts";

const TILE = 44;
const MARK = 28;

/** Where the data comes from, some dots, and Outlayr. Decorative: the sheet's title says it in words. */
export function LogoPair({ source }: { source: ImportSource }) {
    const colors = useColors();
    return (
        <View
            accessibilityElementsHidden
            className="flex-row items-center justify-center gap-2.5 py-1"
            importantForAccessibility="no-hide-descendants"
        >
            <SourceLogo size={TILE} source={source} />
            <View className="flex-row gap-2.5">
                {["a", "b", "c"].map((dot) => (
                    <View className="size-[5px] rounded-full" key={dot} style={{ backgroundColor: colors.subtle }} />
                ))}
            </View>
            <View
                className="items-center justify-center bg-[#f2efe8]"
                style={{
                    borderColor: colors.border,
                    borderCurve: "continuous",
                    borderRadius: TILE * ICON_CORNER,
                    borderWidth: StyleSheet.hairlineWidth,
                    height: TILE,
                    width: TILE,
                }}
            >
                <OutlayrMark color="#17150f" size={MARK} />
            </View>
        </View>
    );
}
