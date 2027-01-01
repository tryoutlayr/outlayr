import type { ReactNode } from "react";
import Animated from "react-native-reanimated";

import { ROW_ARRIVES, ROW_LEAVES, rowsClose } from "./card-motion";
import { useInCard } from "./card-rows";

/** Around anything in a `SettingsCard` that can come or go while the card stays. */
export function CardRow({ children }: { children: ReactNode }) {
    // Tells the card, for children that are not one of the list's rows.
    useInCard();
    return (
        <Animated.View entering={ROW_ARRIVES} exiting={ROW_LEAVES} layout={rowsClose}>
            {children}
        </Animated.View>
    );
}
