import { useState } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, {
    createAnimatedComponent,
    FadeOut,
    ReduceMotion,
    useAnimatedProps,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withSpring,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { Text } from "@/components/text";
import { useMirror, useOnMount } from "@/lib/lifecycle";
import { DISSOLVE_MS, SPRING } from "@/theme/motion";

import { useArea } from "./area-context";
import { OutlayrLogo } from "./connection-logo";
import { LogoTile } from "./logo-tile";

const AnimatedPath = createAnimatedComponent(Path);

export const PICTURE_LOGO = 40;
const HEIGHT = 100;
const CENTER_Y = HEIGHT / 2;
/** From Outlayr's centre to a logo's. Narrower screens pull the logos in. */
const SPAN = 139;
const ROW_OFFSET = 28;
const SEATS = 4;
const STAGGER_MS = 60;
/** The count past four, on a logo's white tile in both themes. */
const ON_WHITE = "#17150f";
/** How much further out a logo starts. */
const ARRIVE_FROM = 1.12;
/** Where the line's handles sit between the logo and Outlayr. */
const HANDLE_NEAR_LOGO = 0.51;
const HANDLE_NEAR_OUTLAYR = 0.44;

function mix(from: number, to: number, amount: number) {
    "worklet";
    return from + (to - from) * amount;
}

/** The first `drawn` of the curve from a logo to Outlayr, split where it stops so the drawn part never moves. */
function linePath(centerX: number, dx: number, dy: number, drawn: number) {
    "worklet";
    const startX = centerX + dx;
    const startY = CENTER_Y + dy;
    const nearX = centerX + dx * HANDLE_NEAR_LOGO;
    const farX = centerX + dx * HANDLE_NEAR_OUTLAYR;
    const firstX = mix(startX, nearX, drawn);
    const middleX = mix(nearX, farX, drawn);
    const middleY = mix(startY, CENTER_Y, drawn);
    const lastX = mix(farX, centerX, drawn);
    const secondX = mix(firstX, middleX, drawn);
    const secondY = mix(startY, middleY, drawn);
    const thirdX = mix(middleX, lastX, drawn);
    const thirdY = mix(middleY, CENTER_Y, drawn);
    const endX = mix(secondX, thirdX, drawn);
    const endY = mix(secondY, thirdY, drawn);
    return `M${startX} ${startY}C${firstX} ${startY} ${secondX} ${secondY} ${endX} ${endY}`;
}

interface ConnectionNodeProps {
    centerX: number;
    children: ReactNode;
    order: number;
    /** Which side of Outlayr: -1 is left. */
    side: -1 | 1;
    span: number;
    y: number;
}

function ConnectionNode({ centerX, children, order, side, span, y }: ConnectionNodeProps) {
    const { ink } = useArea();
    const shownX = useSharedValue(side * ARRIVE_FROM);
    const shownY = useSharedValue(y);
    const arrived = useSharedValue(0);
    useOnMount(() => {
        arrived.set(withDelay(order * STAGGER_MS, withSpring(1, SPRING.gentle), ReduceMotion.System));
        return undefined;
    });
    // `shownX` counts in spans, so a new width moves the logo at once and only a new seat travels.
    // One more connection can move a logo to the other side. It travels there, behind Outlayr's.
    useMirror([side, y], ([nextX, nextY]) => {
        shownX.set(withSpring(nextX, SPRING.gentle));
        shownY.set(withSpring(nextY, SPRING.gentle));
        return undefined;
    });
    const line = useAnimatedProps(() => ({
        d: linePath(centerX, shownX.get() * span, shownY.get(), Math.min(1, Math.max(0, arrived.get()))),
    }));
    const tile = useAnimatedStyle(() => ({
        opacity: arrived.get(),
        transform: [
            { translateX: centerX + shownX.get() * span - PICTURE_LOGO / 2 },
            { translateY: CENTER_Y + shownY.get() - PICTURE_LOGO / 2 },
            { scale: mix(0.9, 1, arrived.get()) },
        ],
    }));
    return (
        <Animated.View className="absolute inset-0" exiting={FadeOut.duration(DISSOLVE_MS)}>
            <Svg height={HEIGHT} style={{ position: "absolute" }} width={centerX * 2}>
                <AnimatedPath
                    animatedProps={line}
                    fill="none"
                    stroke={ink}
                    strokeDasharray="1 6"
                    strokeLinecap="round"
                    strokeOpacity={0.45}
                    strokeWidth={2}
                />
            </Svg>
            <Animated.View className="absolute top-0 left-0" style={tile}>
                {children}
            </Animated.View>
        </Animated.View>
    );
}

export interface ConnectionPictureProps {
    /** Each `logo` at `PICTURE_LOGO`, the ones that matter most first. Past four, the last seat counts the rest. */
    connections: readonly { id: string; logo: ReactNode }[];
}

/** Outlayr's logo and a line to it from everything connected. Not read aloud: the page lists the same things. */
export function ConnectionPicture({ connections }: ConnectionPictureProps) {
    const [width, setWidth] = useState(0);
    const extra = connections.length > SEATS ? connections.length - (SEATS - 1) : 0;
    const nodes = extra === 0 ? [...connections] : connections.slice(0, SEATS - 1);
    if (extra > 0) {
        nodes.push({
            id: "more",
            logo: (
                <LogoTile size={PICTURE_LOGO}>
                    <Text
                        className="text-subtitle font-sans-bold"
                        maxFontSizeMultiplier={1}
                        style={{ color: ON_WHITE }}
                    >
                        {`+${extra}`}
                    </Text>
                </LogoTile>
            ),
        });
    }
    const centerX = width / 2;
    const span = Math.min(SPAN, centerX - PICTURE_LOGO / 2);
    const onLeft = Math.ceil(nodes.length / 2);
    return (
        <View
            accessibilityElementsHidden
            className="items-center justify-center self-stretch"
            importantForAccessibility="no-hide-descendants"
            onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}
            style={{ height: HEIGHT }}
        >
            {width > 0
                ? nodes.map(({ id, logo }, index) => {
                      const left = index < onLeft;
                      const row = left ? index : index - onLeft;
                      const pair = (left ? onLeft : nodes.length - onLeft) === 2;
                      return (
                          <ConnectionNode
                              centerX={centerX}
                              key={id}
                              order={index}
                              side={left ? -1 : 1}
                              span={span}
                              y={pair ? (row * 2 - 1) * ROW_OFFSET : 0}
                          >
                              {logo}
                          </ConnectionNode>
                      );
                  })
                : null}
            <OutlayrLogo size={58} />
        </View>
    );
}
