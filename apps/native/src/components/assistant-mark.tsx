import { SvgXml } from "react-native-svg";

import { ASSISTANT_MARKS } from "@/components/assistant-marks";
import type { AssistantMarkId } from "@/components/assistant-marks";
import { LogoTile } from "@/components/settings/logo-tile";

const GLYPH = 0.6;

export function AssistantMark({ id, size }: { id: AssistantMarkId; size: number }) {
    const mark = ASSISTANT_MARKS[id];
    return (
        <LogoTile background={mark.background} size={size}>
            <SvgXml color={mark.glyph} height={size * GLYPH} width={size * GLYPH} xml={mark.xml} />
        </LogoTile>
    );
}
