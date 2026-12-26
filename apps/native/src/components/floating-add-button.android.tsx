import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Pressable } from "react-native";

import { useLogAddButton } from "@/components/use-log-add-button";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";
import { TourTarget } from "@/tour/tour-target";

const FAB_SIZE = 56;
const FAB_CORNER = 16;
const EDGE = 16;
const PRESSED_ALPHA = 0.12;
const FAB_ELEVATION = 6;

export function FloatingAddButton() {
    const m3 = useMaterialColors();
    const add = useLogAddButton();
    const frame = { bottom: EDGE, height: FAB_SIZE, position: "absolute", right: EDGE, width: FAB_SIZE } as const;

    return (
        <>
            <Pressable
                {...add}
                accessibilityRole="button"
                android_ripple={{ color: withAlpha(m3.onPrimaryContainer, PRESSED_ALPHA) }}
                className="items-center justify-center overflow-hidden"
                style={[
                    frame,
                    { backgroundColor: m3.primaryContainer, borderRadius: FAB_CORNER, elevation: FAB_ELEVATION },
                ]}
            >
                <HugeiconsIcon color={m3.onPrimaryContainer} icon={PlusSignIcon} size={24} strokeWidth={1.8} />
            </Pressable>
            <TourTarget id="log.add" radius={FAB_CORNER} style={frame} />
        </>
    );
}
