import { useReducedMotion } from "react-native-reanimated";

import { useInPane } from "./screen-frame";

/** Beside a list a page does not come out of its tile, so it opens plainly there, as with Reduce Motion. */
export function useTileStill(): boolean {
    const inPane = useInPane();
    return useReducedMotion() || inPane;
}
