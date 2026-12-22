import { HugeiconsIcon } from "@hugeicons/react-native";

import { useColors } from "@/theme/use-colors";

import type { Tool } from "./tools";

export function ToolIcon({ tool, size = 20 }: { tool: Tool; size?: number }) {
    const colors = useColors();
    return <HugeiconsIcon color={colors.muted} icon={tool.icon} size={size} strokeWidth={1.7} />;
}
