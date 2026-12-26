import type { ReactNode } from "react";
import { View } from "react-native";

import { Text } from "@/components/text";

export function OriNotice({ body, children, title }: { body?: string; children?: ReactNode; title?: string }) {
    return (
        <View className="gap-3 pt-4">
            {title ? (
                <Text
                    accessibilityRole="header"
                    className="font-sans-bold text-foreground text-[29px] leading-[35px] tracking-[-0.7px]"
                >
                    {title}
                </Text>
            ) : null}
            {body ? <Text className="text-foreground text-callout leading-snug">{body}</Text> : null}
            {children}
        </View>
    );
}
