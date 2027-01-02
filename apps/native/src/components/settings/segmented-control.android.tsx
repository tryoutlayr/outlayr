import {
    RadioButton,
    SegmentedButton,
    SingleChoiceSegmentedButtonRow,
    Text as ComposeText,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { CardRowText } from "@/components/list/card-row-text";
import { MaterialHost } from "@/components/material-host";
import { useScreenSize } from "@/navigation/screen-frame";

import { fittingSize, textWidth } from "./fitting-size";
import type { SegmentedControlProps } from "./segmented-control";

export type { SegmentedControlProps } from "./segmented-control";

const LABEL_FONT = "GoogleSansFlex_500Medium";
/** Material's `labelLarge`, and how far it shrinks to keep the choices side by side. */
const LABEL_SIZE = 14;
const SMALLEST = 0.85;
/** A button's padding, and some room for the selected one's check mark, which Material draws beside a full label. */
const AROUND_LABEL = 30;
/** The page's margins and the card's padding, until the control is measured. */
const AROUND_CONTROL = 56;

export function SegmentedControl({ onChange, options, value }: SegmentedControlProps) {
    const { fontScale } = useWindowDimensions();
    const screen = useScreenSize();
    const [width, setWidth] = useState(screen.width - AROUND_CONTROL);
    // The whole label: on two lines it makes its button taller than the others, and the check mark sticks out.
    const label = Math.max(...options.map((option) => textWidth(option.label)));
    const fontSize = fittingSize(LABEL_SIZE, label, width / options.length - AROUND_LABEL, fontScale);
    return (
        <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
            {fontSize < LABEL_SIZE * SMALLEST ? (
                <StackedChoices onChange={onChange} options={options} value={value} />
            ) : (
                <MaterialHost matchContents={{ vertical: true }}>
                    <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
                        {options.map((option) => (
                            <SegmentedButton
                                key={option.value}
                                onClick={() => onChange(option.value)}
                                selected={option.value === value}
                            >
                                <SegmentedButton.Label>
                                    <ComposeText style={{ fontFamily: LABEL_FONT, fontSize }}>
                                        {option.label}
                                    </ComposeText>
                                </SegmentedButton.Label>
                            </SegmentedButton>
                        ))}
                    </SingleChoiceSegmentedButtonRow>
                </MaterialHost>
            )}
        </View>
    );
}

/** The same choice one under another, for words that do not fit side by side. */
function StackedChoices({ onChange, options, value }: SegmentedControlProps) {
    return (
        <View accessibilityRole="radiogroup">
            {options.map((option) => (
                <Pressable
                    accessibilityLabel={option.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: option.value === value }}
                    className="min-h-12 flex-row items-center gap-3 py-1 active:opacity-60"
                    key={option.value}
                    onPress={() => onChange(option.value)}
                >
                    <View importantForAccessibility="no-hide-descendants">
                        <MaterialHost matchContents>
                            <RadioButton selected={option.value === value} />
                        </MaterialHost>
                    </View>
                    <View className="flex-1">
                        <CardRowText className="text-subtitle text-m3-on-surface" lineHeight={21} size={15}>
                            {option.label}
                        </CardRowText>
                    </View>
                </Pressable>
            ))}
        </View>
    );
}
