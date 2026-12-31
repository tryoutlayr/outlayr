import { FadeOut, LinearTransition } from "react-native-reanimated";

import { EASE_OUT } from "@/theme/motion";

export const ROW_LEAVES = FadeOut.duration(160);
export const ROWS_CLOSE = LinearTransition.duration(220).easing(EASE_OUT);
