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

const RIM = 2.5;

/** Its symbol is its code, too long for a coin and already the name under it. */
const GLYPHS = new Map([["USDT", "₮"]]);

/** Always the same colour for the same code, so a coin keeps it wherever it is drawn. */
export function coinColor(code: string): string {
    const sum = [...code].reduce((total, letter) => total + (letter.codePointAt(0) ?? 0), 0);
    return COLORS.get(code) ?? OTHERS[sum % OTHERS.length] ?? OTHERS[0];
}

interface CurrencyCoinProps {
    code: string;
    /** A lighter edge, which tells two overlapping coins apart. */
    rimmed?: boolean;
    size: number;
}

export function CurrencyCoin({ code, rimmed = false, size }: CurrencyCoinProps) {
    return (
        <Animated.View
            className="items-center justify-center rounded-full px-1"
            style={{
                backgroundColor: coinColor(code),
                borderColor: "rgba(255, 255, 255, 0.25)",
                borderWidth: rimmed ? RIM : 0,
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

const PAIRS = {
    large: { back: 34, drop: 14, front: 62, width: 86 },
    small: { back: 26, drop: 10, front: 38, width: 53 },
} as const;

/** The ledger's own currency in front, and a second one behind it: `small` on a tile, `large` on its page. */
export function CurrencyCoins({ code, size }: { code: string; size: keyof typeof PAIRS }) {
    const { back, drop, front, width } = PAIRS[size];
    return (
        <View style={{ height: front, width }}>
            <View className="absolute left-0" style={{ top: drop }}>
                <CurrencyCoin code={code === "EUR" ? "USD" : "EUR"} rimmed size={back} />
            </View>
            <View className="absolute right-0">
                <CurrencyCoin code={code} rimmed size={front} />
            </View>
        </View>
    );
}
