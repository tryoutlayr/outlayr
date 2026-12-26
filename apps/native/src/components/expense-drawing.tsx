import { CANONICAL_CATEGORY_NAMES } from "@outlayr/money/contract";
import { Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import type { CategoryMetaRow } from "@/data/categories";
import { glyphShade } from "@/theme/shade";
import { useIsDark } from "@/theme/use-is-dark";

import { CategoryIcon } from "./category-icon";
import { accountArt, expenseArt, printColors } from "./expense-art";

const drawings = { ...expenseArt, ...accountArt };
type Expense = keyof typeof accountArt | (typeof CANONICAL_CATEGORY_NAMES.expense)[number];

export function ExpenseDrawing({
    preset,
    category,
    size,
}: {
    preset?: Expense;
    category?: CategoryMetaRow;
    size: number;
}) {
    const dark = useIsDark();
    const palette = dark ? printColors.dark : printColors.light;
    const name = preset ?? CANONICAL_CATEGORY_NAMES.expense.find((key) => key === category?.preset);
    const tilt = name === "Transport" || name === "Coffee" ? "-9deg" : "5deg";
    const frame = { width: size, height: size, transform: [{ rotate: tilt }] };
    if (name) {
        return (
            <Svg accessible={false} style={frame} width={size} height={size} viewBox="0 0 100 100">
                {drawings[name].map(([color, d, width]) => (
                    <Path
                        key={d}
                        d={d}
                        fill={width ? "none" : palette[color]}
                        stroke={width ? palette[color] : "none"}
                        strokeWidth={width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                ))}
            </Svg>
        );
    }
    const color = category?.color ? glyphShade(category.color, dark) : palette.ink;
    return (
        <View accessible={false} style={frame} className="items-center justify-center">
            {category?.emoji && !category.icon ? (
                <Text style={{ fontSize: size * 0.58 }}>{category.emoji}</Text>
            ) : (
                <CategoryIcon name={category?.icon} color={color} size={size * 0.79} />
            )}
            <Svg width={size} height={size * 0.1} viewBox="0 0 100 10">
                <Path d="M16 7Q41 2 84 7" stroke={color} strokeWidth={4} strokeLinecap="round" fill="none" />
            </Svg>
        </View>
    );
}
