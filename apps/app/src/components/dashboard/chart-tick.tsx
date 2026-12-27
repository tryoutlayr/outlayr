import type { CSSProperties } from "react";
import { Text } from "recharts";
import type { XAxisTickContentProps } from "recharts";

/** Axis tick that anchors the first label to the start and the last to the end, unless the plot is inset for both. */
export function EdgeTick({
    className,
    index,
    inset = false,
    payload,
    style,
    textAnchor,
    tickFormatter,
    verticalAnchor,
    visibleTicksCount,
    x,
    y,
}: XAxisTickContentProps & { className?: string; inset?: boolean; style?: CSSProperties }) {
    const value = String(payload.value);
    const label = tickFormatter?.(value, index) ?? value;
    let anchor = textAnchor;
    if (inset) {
        anchor = "middle";
    } else if (index === 0) {
        anchor = "start";
    } else if (index === visibleTicksCount - 1) {
        anchor = "end";
    }
    return (
        <Text
            className={className}
            fill="var(--color-app-muted)"
            style={{ fontFamily: "var(--font-mono, monospace)", fontVariantNumeric: "tabular-nums", ...style }}
            textAnchor={anchor}
            verticalAnchor={verticalAnchor}
            x={x}
            y={y}
        >
            {label}
        </Text>
    );
}
