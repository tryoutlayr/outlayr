import { Canvas, FilterMode, Fill, Group, ImageShader, MipmapMode, Picture, Shader } from "@shopify/react-native-skia";
import type { SkImage } from "@shopify/react-native-skia";
import { View } from "react-native";
import { useDerivedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

import { curlUniforms, lyingSheet, rolledSheet } from "./curl-shader";
import { ringsPicture } from "./rings";

/** The sheet grows towards the eye as it lifts, so it leaves the pad's sides. */
const SIDE = 20;
const SAMPLING = { filter: FilterMode.Linear, mipmap: MipmapMode.None } as const;

interface PageCurlProps {
    /** The back of the paper, as 0 to 1 channels. */
    back: number[];
    dark: boolean;
    height: number;
    /** A snapshot of the page that is turning; null while the pad is still. */
    sheet: SkImage | null;
    turn: SharedValue<number>;
    width: number;
}

/** The pad's rings and the sheet passing over them, drawn above the real page and never in its way. */
export function PageCurl({ back, dark, height, sheet, turn, width }: PageCurlProps) {
    const rings = ringsPicture(width, dark);
    const uniforms = useDerivedValue(() => curlUniforms(turn.get(), width, height, back, dark));
    const inFront = useDerivedValue(() => Math.min(1, uniforms.get().fall / 0.35));
    // Room above the rings for the sheet at its tallest.
    const above = Math.round(height * 0.52);
    const page =
        sheet === null ? null : (
            <ImageShader
                fit="fill"
                height={height}
                image={sheet}
                sampling={SAMPLING}
                tx="decal"
                ty="decal"
                width={width}
                x={0}
                y={0}
            />
        );

    return (
        <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={{
                height: above + height + 8,
                left: -SIDE,
                position: "absolute",
                top: -above,
                width: width + SIDE * 2,
            }}
        >
            <Canvas style={{ flex: 1 }}>
                <Group transform={[{ translateX: SIDE }, { translateY: above }]}>
                    {page === null ? null : (
                        <Fill>
                            <Shader source={lyingSheet} uniforms={uniforms}>
                                {page}
                            </Shader>
                        </Fill>
                    )}
                    <Picture picture={rings} />
                    {page === null ? null : (
                        <>
                            <Fill>
                                <Shader source={rolledSheet} uniforms={uniforms}>
                                    {page}
                                </Shader>
                            </Fill>
                            <Group layer opacity={inFront}>
                                <Picture picture={rings} />
                            </Group>
                        </>
                    )}
                </Group>
            </Canvas>
        </View>
    );
}
