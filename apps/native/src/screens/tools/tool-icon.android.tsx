import { HugeiconsIcon } from "@hugeicons/react-native";

import { useMaterialColors } from "@/theme/use-material-colors";

import type { Tool } from "./tools";

export function ToolIcon({ tool, size = 20 }: { tool: Tool; size?: number }) {
    const m3 = useMaterialColors();
    return <HugeiconsIcon color={m3.onSurfaceVariant} icon={tool.icon} size={size} strokeWidth={1.7} />;
}
