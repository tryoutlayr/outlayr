import { useState } from "react";
import type { ComponentProps } from "react";
import { useWindowDimensions } from "react-native";

import { fittingSize, longestWord } from "@/components/settings/fitting-size";
import { Text } from "@/components/text";
import { useTitleLineHeight } from "@/hooks/use-accessibility-text-size";
import { useScreenSize } from "@/navigation/screen-frame";

/** The page's margins and the card's padding: what is beside the text at the largest sizes, until it is measured. */
const AROUND_TEXT = 56;

interface CardRowTextProps extends Omit<ComponentProps<typeof Text>, "children" | "onLayout" | "style"> {
    children: string;
    lineHeight: number;
    /** The size its class gives it. */
    size: number;
}

/** Text that shrinks instead of breaking a word. An address has no words and may break. */
export function CardRowText({ children, lineHeight, size, ...text }: CardRowTextProps) {
    const { fontScale } = useWindowDimensions();
    const screen = useScreenSize();
    const [room, setRoom] = useState(screen.width - AROUND_TEXT);
    const word = children.includes("@") ? 0 : longestWord(children);
    const fontSize = fittingSize(size, word, room, fontScale);
    const fittedLine = useTitleLineHeight((lineHeight * fontSize) / size);
    return (
        <Text
            {...text}
            onLayout={({ nativeEvent: { layout } }) => {
                // Most words fit, and those rows must not draw twice.
                if (fittingSize(size, word, Math.min(layout.width, room), fontScale) < size) {
                    setRoom(layout.width);
                }
            }}
            style={fontSize < size ? { fontSize, lineHeight: fittedLine } : undefined}
        >
            {children}
        </Text>
    );
}
