import { View } from "react-native";
import Animated from "react-native-reanimated";

import { Text } from "@/components/text";
import { currencySymbol } from "@/domain/money";
import { DISSOLVE_MS } from "@/theme/motion";

const COLORS = new Map([
    ["EUR", "#3f7fb5"],
    ["USD", "#0b7a4b"],
    ["USDT", "#1f8f7d"],
    ["VES", "#a2672a"],
]);
const OTHERS = ["#5f3591", "#9c2f3f", "#1a5486", "#6b5a1e"] as const;

/** Its symbol is its code, too long for a coin and already the name under it. */
const GLYPHS = new Map([["USDT", "₮"]]);

/** Always the same colour for the same code, so a coin keeps it wherever it is drawn. */
export function coinColor(code: string): string {
    const sum = [...code].reduce((total, letter) => total + (letter.codePointAt(0) ?? 0), 0);
    return COLORS.get(code) ?? OTHERS[sum % OTHERS.length] ?? OTHERS[0];
}

export function CurrencyCoin({ code, size }: { code: string; size: number }) {
    return (
        <Animated.View
            className="items-center justify-center rounded-full px-1"
            style={{
                backgroundColor: coinColor(code),
                borderColor: "rgba(255, 255, 255, 0.25)",
                borderWidth: size / 25,
                height: size,
                transitionDuration: DISSOLVE_MS,
                transitionProperty: "backgroundColor",
                width: size,
            }}
        >
            <Text
                adjustsFontSizeToFit
                allowFontScaling={false}
                className="font-sans-bold"
                numberOfLines={1}
                style={{ color: "#ffffff", fontSize: size * 0.46, lineHeight: size * 0.6 }}
            >
                {GLYPHS.get(code) ?? currencySymbol(code).replace(/\.$/u, "")}
            </Text>
        </Animated.View>
    );
}

/** The ledger's own currency in front, and a second one behind it. */
export function CurrencyCoins({ code }: { code: string }) {
    return (
        <View className="h-[62px] w-[86px]">
            <View className="absolute top-3.5 left-0">
                <CurrencyCoin code={code === "EUR" ? "USD" : "EUR"} size={34} />
            </View>
            <View className="absolute right-0">
                <CurrencyCoin code={code} size={62} />
            </View>
        </View>
    );
}
