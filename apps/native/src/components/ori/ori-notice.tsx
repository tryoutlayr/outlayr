import type { ReactNode } from "react";
import { View } from "react-native";

import { Text } from "@/components/text";
import { LARGEST_TITLE_FONT_SCALE, useCappedLineHeight } from "@/hooks/use-accessibility-text-size";

export function OriNotice({ body, children, title }: { body?: string; children?: ReactNode; title?: string }) {
    const lineHeight = useCappedLineHeight(35, LARGEST_TITLE_FONT_SCALE);
    return (
        <View className="gap-3 pt-4">
            {title ? (
                <Text
                    accessibilityRole="header"
                    className="font-sans-bold text-foreground text-[29px] tracking-[-0.7px]"
                    maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                    style={{ lineHeight }}
                >
                    {title}
                </Text>
            ) : null}
            {body ? <Text className="text-foreground text-callout leading-snug">{body}</Text> : null}
            {children}
        </View>
    );
}
