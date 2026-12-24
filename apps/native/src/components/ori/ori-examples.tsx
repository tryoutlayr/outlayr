import ArrowUpRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Fragment } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { useColors } from "@/theme/use-colors";

const MAX_EXAMPLES = 3;

export function OriExamples({ examples, onPick }: { examples: readonly string[]; onPick: (text: string) => void }) {
    const colors = useColors();
    const shown = examples.slice(0, MAX_EXAMPLES);
    return (
        <View>
            {shown.map((example, index) => (
                <Fragment key={`${index}:${example}`}>
                    {index === 0 ? null : <View className="bg-border h-px" />}
                    <Pressable
                        accessibilityLabel={example}
                        accessibilityRole="button"
                        className="min-h-[52px] flex-row items-center gap-3 py-2.5 active:opacity-60"
                        onPress={() => onPick(example)}
                    >
                        <Text className="font-sans-medium text-foreground text-callout flex-1">{example}</Text>
                        <HugeiconsIcon color={colors.tint} icon={ArrowUpRight01Icon} size={18} strokeWidth={2.2} />
                    </Pressable>
                </Fragment>
            ))}
        </View>
    );
}
