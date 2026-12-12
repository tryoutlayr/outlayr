import { StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { ASSISTANT_MARKS } from "@/components/assistant-marks";
import type { AssistantMarkId } from "@/components/assistant-marks";
import { useColors } from "@/theme/use-colors";

const GLYPH = 0.6;
const CORNER = 0.225;

export function AssistantMark({ id, size }: { id: AssistantMarkId; size: number }) {
    const colors = useColors();
    const mark = ASSISTANT_MARKS[id];
    return (
        // The hairline keeps white tiles visible in light mode and black ones in dark mode.
        <View
            style={{
                alignItems: "center",
                backgroundColor: mark.background,
                borderColor: colors.border,
                borderCurve: "continuous",
                borderRadius: size * CORNER,
                borderWidth: StyleSheet.hairlineWidth,
                height: size,
                justifyContent: "center",
                width: size,
            }}
        >
            <SvgXml color={mark.glyph} height={size * GLYPH} width={size * GLYPH} xml={mark.xml} />
        </View>
    );
}
