import { View } from "react-native";
import Animated from "react-native-reanimated";

import { OriSlot, OriWords, QUICK_IN, useOriMeasure } from "./ori-stage";

export function OriHeader({ text }: { text: string }) {
    const measure = useOriMeasure();
    return (
        <View onLayout={measure}>
            <View className="flex-row items-center gap-3 px-5 pt-8 pb-4">
                <OriSlot size={44} />
                <Animated.View className="flex-1 flex-row" entering={QUICK_IN}>
                    <OriWords text={text} />
                </Animated.View>
            </View>
            <View className="bg-border mx-5 h-px" />
        </View>
    );
}
