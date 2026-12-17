"use client";

import type { ComponentProps, ReactElement } from "react";
import { useActiveTooltipCoordinate, useChartWidth, usePlotArea } from "recharts";

import { ChartTooltip } from "@/components/ui/chart";

const EDGE = 8;
const GAP = 24;
const WRAPPER_STYLE = { pointerEvents: "none", zIndex: 20 } as const;

interface PlotTooltipProps {
    content: ReactElement;
    cursor?: ComponentProps<typeof ChartTooltip>["cursor"];
    height: number;
    width: number;
}

/** A chart tooltip placed beside the hovered mark, never over it. */
export function PlotTooltip({ content, cursor, height, width }: PlotTooltipProps) {
    const coordinate = useActiveTooltipCoordinate();
    const chartWidth = useChartWidth();
    const plotArea = usePlotArea();
    let position: { x: number; y: number } | undefined;
    if (coordinate && chartWidth && plotArea) {
        const minX = EDGE;
        const maxX = Math.max(minX, chartWidth - width - EDGE);
        // Beside the hovered mark, flipping to its left near the right edge; a far-edge spot covered other bars.
        const right = coordinate.x + GAP;
        const x = right <= maxX ? right : Math.min(Math.max(coordinate.x - width - GAP, minX), maxX);
        const y = Math.min(
            Math.max(coordinate.y - height / 2, plotArea.y),
            Math.max(plotArea.y, plotArea.y + plotArea.height - height)
        );
        position = { x, y };
    }
    return (
        <ChartTooltip
            content={content}
            cursor={cursor}
            isAnimationActive={false}
            position={position}
            wrapperStyle={WRAPPER_STYLE}
        />
    );
}
