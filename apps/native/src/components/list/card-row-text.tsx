import { useState } from "react";
import type { ComponentProps } from "react";
import { useWindowDimensions } from "react-native";

import { fittingSize, longestWord } from "@/components/settings/fitting-size";
import { Text } from "@/components/text";
import { useAccessibilityTextSize, useTitleLineHeight } from "@/hooks/use-accessibility-text-size";
import { useScreenSize } from "@/navigation/screen-frame";

/** The page's margins and the card's padding, which is all there is beside a row's text at the largest sizes. */
const AROUND_TEXT = 56;

interface CardRowTextProps extends Omit<ComponentProps<typeof Text>, "children" | "onLayout" | "style"> {
    children: string;
    lineHeight: number;
    /** The size its class gives it. */
    size: number;
}

/** Text that shrinks at the accessibility sizes instead of breaking a word. An address has no words and may break. */
export function CardRowText({ children, lineHeight, size, ...text }: CardRowTextProps) {
    const largeText = useAccessibilityTextSize();
    const { fontScale } = useWindowDimensions();
    const screen = useScreenSize();
    const [room, setRoom] = useState(screen.width - AROUND_TEXT);
    const fontSize =
        largeText && !children.includes("@") ? fittingSize(size, longestWord(children), room, fontScale) : size;
    const fittedLine = useTitleLineHeight((lineHeight * fontSize) / size);
    return (
        <Text
            {...text}
            onLayout={largeText ? ({ nativeEvent }) => setRoom(nativeEvent.layout.width) : undefined}
            style={fontSize < size ? { fontSize, lineHeight: fittedLine } : undefined}
        >
            {children}
        </Text>
    );
}
