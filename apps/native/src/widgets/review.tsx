import { Button, HStack, Image, Link, Rectangle, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
    accessibilityLabel,
    buttonStyle,
    containerBackground,
    font,
    foregroundStyle,
    frame,
    layoutPriority,
    lineLimit,
    minimumScaleFactor,
    monospacedDigit,
    widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import type { WidgetEnvironment } from "expo-widgets";
import { createWidget } from "expo-widgets";

import { REVIEW_PLACEHOLDER } from "./placeholders";
import type { ReviewCountProps, ReviewRowProps, ReviewWidgetProps } from "./review-props";

/** Runs in the extension's `JSContext`: see `budget.tsx`. A press can only hand props back, so the app files it. */
const ReviewWidget = (props: ReviewWidgetProps, environment: WidgetEnvironment) => {
    "widget";

    const scheme = environment.colorScheme === "dark" ? "dark" : "light";
    const palette = props.chrome[scheme];
    const large = environment.widgetFamily === "systemLarge";
    const confirmed = props.pressed?.batch === props.batch ? props.pressed.ids : props.carried;
    // The last one stays, filled in, so the tap shows and can be undone. Earlier ones make room for the next rows.
    const gone = confirmed.slice(0, -1);
    let limit = 2;
    if (large) {
        limit = props.counts.length > 0 ? 6 : 7;
    }
    const rows = props.rows.filter((row) => !gone.includes(row.id)).slice(0, limit);
    const left = props.total - confirmed.length;

    const hairline = <Rectangle modifiers={[frame({ height: 1 }), foregroundStyle(palette.border)]} />;

    const row = (entry: ReviewRowProps) => {
        const done = confirmed.includes(entry.id);
        return (
            <VStack key={entry.id} spacing={0}>
                {hairline}
                <HStack modifiers={[frame({ maxHeight: 44 })]} spacing={8}>
                    <Link destination={entry.url}>
                        <HStack spacing={8}>
                            <VStack alignment="leading" spacing={1}>
                                <Text
                                    modifiers={[
                                        font({ design: "rounded", size: 14, weight: "medium" }),
                                        foregroundStyle(done ? palette.muted : palette.ink),
                                        lineLimit(1),
                                    ]}
                                >
                                    {entry.note}
                                </Text>
                                <Text
                                    modifiers={[
                                        font({ design: "rounded", size: 11 }),
                                        foregroundStyle(palette.muted),
                                        lineLimit(1),
                                    ]}
                                >
                                    {entry.source}
                                </Text>
                            </VStack>
                            <Spacer />
                            <Text
                                modifiers={[
                                    font({ design: "rounded", size: 14, weight: "semibold" }),
                                    monospacedDigit(),
                                    foregroundStyle(entry.income ? palette.income : palette.ink),
                                    lineLimit(1),
                                    minimumScaleFactor(0.7),
                                    layoutPriority(1),
                                ]}
                            >
                                {entry.amount}
                            </Text>
                        </HStack>
                    </Link>
                    <Button
                        modifiers={[
                            buttonStyle("plain"),
                            accessibilityLabel(`${done ? props.confirmed : props.confirm}, ${entry.note}`),
                        ]}
                        onPress={() => ({
                            pressed: {
                                batch: props.batch,
                                ids: done ? confirmed.filter((id) => id !== entry.id) : [...confirmed, entry.id],
                            },
                        })}
                        target={`confirm:${entry.id}`}
                    >
                        <HStack modifiers={[frame({ alignment: "trailing", height: 36, width: 40 })]}>
                            <Image
                                color={done ? palette.ink : palette.muted}
                                modifiers={[font({ size: 25 })]}
                                systemName={done ? "checkmark.circle.fill" : "checkmark.circle"}
                            />
                        </HStack>
                    </Button>
                </HStack>
            </VStack>
        );
    };

    const quiet = (value: string) => (
        <Text
            modifiers={[
                font({ design: "rounded", size: 12, weight: "medium" }),
                foregroundStyle(palette.muted),
                lineLimit(1),
                minimumScaleFactor(0.8),
            ]}
        >
            {value}
        </Text>
    );

    const chevron = (
        <Image color={palette.muted} modifiers={[font({ size: 10, weight: "semibold" })]} systemName="chevron.right" />
    );

    const wideCount = (count: ReviewCountProps) => (
        <VStack key={count.url} spacing={0}>
            {hairline}
            <Link destination={count.url}>
                <HStack modifiers={[frame({ height: 30 })]} spacing={5}>
                    {quiet(count.label)}
                    <Spacer />
                    {quiet(count.action)}
                    {chevron}
                </HStack>
            </Link>
        </VStack>
    );

    const narrowCounts = (
        <VStack spacing={0}>
            {hairline}
            <HStack modifiers={[frame({ height: 24 })]} spacing={12}>
                {props.counts.map((count, index) => (
                    <HStack key={count.url} spacing={12}>
                        {index > 0 ? <Spacer /> : null}
                        <Link destination={count.url}>
                            <HStack spacing={5}>
                                {quiet(
                                    props.counts.length > 1 && index === 0
                                        ? count.label
                                        : `${count.label} · ${count.action}`
                                )}
                                {chevron}
                            </HStack>
                        </Link>
                    </HStack>
                ))}
                {props.counts.length === 1 ? <Spacer /> : null}
            </HStack>
        </VStack>
    );

    return (
        <VStack
            alignment="leading"
            modifiers={[widgetURL(props.url), containerBackground(palette.background, "widget")]}
            spacing={0}
        >
            {/* Its own link: the first row's reaches up over it, and beats `widgetURL`. */}
            <Link destination={props.url}>
                <HStack modifiers={[frame({ alignment: "top", height: 23 })]}>
                    <Text
                        modifiers={[
                            font({ design: "rounded", size: 14, weight: "semibold" }),
                            monospacedDigit(),
                            foregroundStyle(palette.ink),
                            lineLimit(1),
                        ]}
                    >
                        {left > 0 ? `${props.title} · ${left}` : props.title}
                    </Text>
                    <Spacer />
                </HStack>
            </Link>
            {rows.length === 0 ? (
                <VStack alignment="leading" spacing={0}>
                    {hairline}
                    <Spacer />
                    <Text
                        modifiers={[
                            font({ design: "rounded", size: 20, weight: "semibold" }),
                            foregroundStyle(palette.ink),
                            lineLimit(1),
                        ]}
                    >
                        {props.empty}
                    </Text>
                    <Spacer />
                </VStack>
            ) : (
                rows.map(row)
            )}
            {rows.length > 0 ? <Spacer /> : null}
            {large ? props.counts.map(wideCount) : null}
            {!large && props.counts.length > 0 ? narrowCounts : null}
        </VStack>
    );
};

export default createWidget<ReviewWidgetProps>("Review", ReviewWidget, REVIEW_PLACEHOLDER);
