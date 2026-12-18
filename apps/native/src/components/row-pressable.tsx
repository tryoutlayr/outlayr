import type { PressableProps } from "react-native";

import { PressScale } from "./press-scale";

export type RowPressableProps = Omit<PressableProps, "style"> & { className?: string };

const ROW_PRESS_OPACITY = 0.7;
const ROW_PRESS_SCALE = 0.98;

export function RowPressable(props: RowPressableProps) {
    return <PressScale pressOpacity={ROW_PRESS_OPACITY} pressScale={ROW_PRESS_SCALE} {...props} />;
}
