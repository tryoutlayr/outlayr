import { useMirror } from "@outlayr/shared/lifecycle";
import { useBox } from "@outlayr/shared/use-box";
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";

import { ChartPath, ChartRect } from "@/components/ui/chart-motion";
import { useViewport } from "@/lib/viewport";

import { stepKey } from "./model";
import type { Waterfall, WaterfallBar } from "./model";

const DESKTOP_HEIGHT = 330;
const DESKTOP_GAP = 14;
const COMPACT_ROW = 48;
const COMPACT_BAR_HEIGHT = 21;
const LABEL_FONT = 12;
const NAME_FONT = 13;
const AMOUNT_FONT = 13;

interface WaterfallGeometry {
    barWidth: number;
    compact: boolean;
    gap: number;
    height: number;
    plotBottom: number;
    plotLeft: number;
    plotRight: number;
    plotTop: number;
    step: number;
    width: number;
}

export function boundsOf(flow: Waterfall) {
    const values = [0];
    for (const bar of flow.bars) {
        values.push(bar.start, bar.end);
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    return { max, min };
}

function geometryOf(flow: Waterfall, width: number): WaterfallGeometry {
    const compact = width < 560;
    const height = compact ? flow.bars.length * COMPACT_ROW + 8 : DESKTOP_HEIGHT;
    const barCount = Math.max(flow.bars.length, 1);
    const plotLeft = 6;
    const plotRight = width - 6;
    const gap = DESKTOP_GAP;
    const usable = plotRight - plotLeft;
    const barWidth = Math.max((usable - gap * (barCount - 1)) / barCount, 8);
    const step = barWidth + gap;
    return {
        barWidth,
        compact,
        gap,
        height,
        plotBottom: height - 44,
        plotLeft,
        plotRight,
        plotTop: 48,
        step,
        width,
    };
}

function barDisplayAmount(
    bar: WaterfallBar,
    formatAmount: (value: number) => string,
    formatSigned: (value: number) => string
) {
    if (bar.kind === "category") {
        return formatSigned(-bar.amount);
    }
    return bar.amount < 0 ? formatSigned(bar.amount) : formatAmount(bar.amount);
}

function barLabelOf(
    bar: WaterfallBar,
    categoryName: (id: string) => string,
    incomeLabel: string,
    keptLabel: string,
    spentLabel: string,
    otherLabel: string
) {
    if (bar.kind === "income") {
        return incomeLabel;
    }
    if (bar.kind === "spent") {
        return spentLabel;
    }
    if (bar.kind === "kept") {
        return keptLabel;
    }
    return bar.categoryId === null ? otherLabel : categoryName(bar.categoryId);
}

function labelLinesOf(label: string, maxChars: number) {
    if (label.length <= maxChars) {
        return [label];
    }
    const words = label.split(/\s+/);
    if (words.length > 1) {
        let first = "";
        let second = "";
        for (const word of words) {
            if (first === "") {
                first = word;
            } else if (second === "" && `${first} ${word}`.length <= maxChars) {
                first = `${first} ${word}`;
            } else {
                second = second === "" ? word : `${second} ${word}`;
            }
        }
        if (second !== "" && second.length <= maxChars) {
            return [first, second];
        }
    }
    return [`${label.slice(0, Math.max(maxChars - 1, 1))}…`];
}

function barFillOf(bar: WaterfallBar, categoryColor: (id: string | null) => string) {
    return bar.kind === "category" ? categoryColor(bar.categoryId) : "var(--color-app-ink)";
}

function barKeyOf(bar: WaterfallBar) {
    if (bar.kind !== "category") {
        return bar.kind;
    }
    return bar.categoryId === null ? "other" : `category:${bar.categoryId}`;
}

function columnX(index: number, geometry: WaterfallGeometry) {
    return geometry.plotLeft + index * geometry.step + geometry.gap / 2;
}

function yScaleOf(flow: Waterfall, geometry: WaterfallGeometry) {
    const { min, max } = boundsOf(flow);
    const low = min === max ? 0 : min;
    const high = min === max ? 1 : max;
    return (value: number) =>
        geometry.plotBottom - ((value - low) / (high - low)) * (geometry.plotBottom - geometry.plotTop);
}

function compactXScaleOf(flow: Waterfall, geometry: WaterfallGeometry) {
    const { min, max } = boundsOf(flow);
    const low = min === max ? 0 : min;
    const high = min === max ? 1 : max;
    const labelX = Math.max(geometry.width * 0.52, geometry.width - 150);
    const left = 6;
    const right = labelX - 12;
    return {
        labelX,
        xOf: (value: number) => left + ((value - low) / (high - low)) * (right - left),
    };
}

export interface WaterfallChartProps {
    activeLabel: string;
    categoryColor: (categoryId: string | null) => string;
    categoryName: (categoryId: string) => string;
    flow: Waterfall;
    formatAmount: (value: number) => string;
    formatSigned: (value: number) => string;
    hint: string;
    incomeLabel: string;
    keptLabel: string;
    onClose: () => void;
    onSelect: (bar: WaterfallBar) => void;
    otherLabel: string;
    selectedKey: string | null;
    spentLabel: string;
}

/** Income down through each category to kept, with clickable steps and labelled amounts. */
export function WaterfallChart({
    activeLabel,
    categoryColor,
    categoryName,
    flow,
    formatAmount,
    formatSigned,
    hint,
    incomeLabel,
    keptLabel,
    onClose,
    onSelect,
    otherLabel,
    selectedKey,
    spentLabel,
}: WaterfallChartProps) {
    const phone = useViewport({ below: 48 });
    const [ref, box] = useBox<HTMLDivElement>({ height: 0, width: 0 });
    const hintId = useId();
    const [hoverId, setHoverId] = useState<string | null>(null);
    const [cursorId, setCursorId] = useState<string | null>(selectedKey);
    useMirror([selectedKey], () => {
        setCursorId(selectedKey);
    });
    // Steps and their HTML labels are laid out in measured pixels, so they wait for the first measurement
    // rather than paint at a guessed width and jump.
    const unmeasured = box.width === 0;
    const width = Math.max(box.width, phone ? 320 : 560);
    const geometry = geometryOf(flow, width);
    const { compact, height, plotBottom, plotTop, width: chartWidth } = geometry;
    const activeId = hoverId ?? cursorId ?? selectedKey;
    const labelOf = (bar: WaterfallBar) =>
        barLabelOf(bar, categoryName, incomeLabel, keptLabel, spentLabel, otherLabel);
    const selectBar = (bar: WaterfallBar) => {
        if (bar.kind === "kept") {
            return;
        }
        setCursorId(bar.id);
        onSelect(bar);
    };
    const barKeys = flow.bars.map((bar) => bar.id);
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        let next: string | null = null;
        switch (event.key) {
            case "ArrowLeft": {
                next = stepKey(barKeys, activeId, -1);
                break;
            }
            case "ArrowRight": {
                next = stepKey(barKeys, activeId, 1);
                break;
            }
            case "Home": {
                next = flow.bars[0]?.id ?? null;
                break;
            }
            case "End": {
                next = flow.bars.at(-1)?.id ?? null;
                break;
            }
            case "Enter":
            case " ": {
                const active = flow.bars.find((bar) => bar.id === activeId) ?? flow.bars[0];
                if (active !== undefined && active.kind !== "kept") {
                    event.preventDefault();
                    selectBar(active);
                }
                return;
            }
            case "Escape": {
                event.preventDefault();
                onClose();
                return;
            }
            default: {
                return;
            }
        }
        if (next !== null) {
            event.preventDefault();
            setHoverId(null);
            setCursorId(next);
        }
    };

    const current = flow.bars.findIndex((bar) => bar.id === activeId);
    const activeIndex = Math.max(current, 0);
    const highlighted = current === -1 ? flow.bars.findIndex((bar) => barKeyOf(bar) === selectedKey) : current;
    const keyboardInput = (
        <input
            aria-describedby={hintId}
            aria-label={activeLabel}
            className="sr-only"
            max={Math.max(flow.bars.length - 1, 0)}
            min={0}
            onChange={(event) => {
                const bar = flow.bars[Number(event.currentTarget.value)];
                if (bar !== undefined) {
                    setHoverId(null);
                    setCursorId(bar.id);
                }
            }}
            onKeyDown={onKeyDown}
            step={1}
            type="range"
            value={activeIndex}
        />
    );
    if (compact) {
        const scale = compactXScaleOf(flow, geometry);
        return (
            <div
                className="has-[input:focus-visible]:outline-app-tint rounded-app-sm min-w-0 outline-none has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2"
                ref={ref}
            >
                {keyboardInput}
                <div className="relative" style={{ height, visibility: unmeasured ? "hidden" : undefined }}>
                    <svg
                        aria-hidden
                        className="block w-full"
                        onPointerLeave={() => setHoverId(null)}
                        height={height}
                        viewBox={`0 0 ${chartWidth} ${height}`}
                        width="100%"
                    >
                        {highlighted === -1 ? null : (
                            <ChartRect
                                pointerEvents="none"
                                fill="var(--color-app-fill)"
                                height={COMPACT_ROW}
                                rx={4}
                                width={chartWidth}
                                x={0}
                                y={2 + highlighted * COMPACT_ROW}
                            />
                        )}
                        {flow.bars.map((bar, index) => {
                            const rowY = 8 + index * COMPACT_ROW;
                            const x0 = scale.xOf(bar.start);
                            const x1 = scale.xOf(bar.end);
                            const selected = selectedKey !== null && selectedKey === barKeyOf(bar);
                            const endX = scale.xOf(bar.end);
                            const label = labelOf(bar);
                            const amountLabel = barDisplayAmount(bar, formatAmount, formatSigned);
                            const interactive = bar.kind !== "kept";
                            return (
                                <g
                                    data-flow-category={
                                        interactive && bar.categoryId !== null ? bar.categoryId : undefined
                                    }
                                    data-flow-waterfall="bar"
                                    key={bar.id}
                                    onClick={interactive ? () => selectBar(bar) : undefined}
                                    onPointerEnter={() => setHoverId(bar.id)}
                                    style={{
                                        animationDelay: `${Math.min(index * 12, 96)}ms`,
                                        cursor: interactive ? "pointer" : "default",
                                    }}
                                    tabIndex={interactive ? -1 : undefined}
                                >
                                    <rect
                                        fill="transparent"
                                        height={COMPACT_ROW}
                                        width={chartWidth}
                                        x={0}
                                        y={rowY - 6}
                                    />
                                    <ChartRect
                                        fill={barFillOf(bar, categoryColor)}
                                        height={COMPACT_BAR_HEIGHT}
                                        rx={2}
                                        stroke={selected ? "var(--color-app-ink)" : "none"}
                                        strokeWidth={selected ? 1.5 : 0}
                                        width={Math.max(Math.abs(x1 - x0), bar.amount === 0 ? 0 : 1.5)}
                                        x={Math.min(x0, x1)}
                                        y={rowY}
                                    />
                                    {index < flow.bars.length - 1 ? (
                                        <ChartPath
                                            d={`M${endX} ${rowY + COMPACT_BAR_HEIGHT}V${rowY + COMPACT_ROW}`}
                                            fill="none"
                                            stroke="var(--color-app-muted)"
                                            strokeDasharray="2 3"
                                            strokeWidth={1}
                                        />
                                    ) : null}
                                    <text
                                        fill="var(--color-app-ink)"
                                        style={{
                                            fontFamily: "var(--font-mono)",
                                            fontSize: NAME_FONT,
                                            fontWeight: 500,
                                        }}
                                        x={scale.labelX}
                                        y={rowY + 15}
                                    >
                                        {label}
                                    </text>
                                    <text
                                        fill={
                                            highlighted === index || selected
                                                ? "var(--color-app-ink)"
                                                : "var(--color-app-muted)"
                                        }
                                        style={{
                                            fontFamily: "var(--font-mono)",
                                            fontSize: LABEL_FONT,
                                            fontWeight: 500,
                                        }}
                                        x={scale.labelX}
                                        y={rowY + 35}
                                    >
                                        {amountLabel}
                                    </text>
                                </g>
                            );
                        })}
                    </svg>
                </div>
                <span className="sr-only" id={hintId}>
                    {hint}
                </span>
                <table className="sr-only">
                    <caption>{activeLabel}</caption>
                    <tbody>
                        {flow.bars.map((bar) => (
                            <tr key={bar.id}>
                                <th scope="row">{labelOf(bar)}</th>
                                <td>{barDisplayAmount(bar, formatAmount, formatSigned)}</td>
                                <td>{formatAmount(bar.end)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        );
    }

    const yOf = yScaleOf(flow, geometry);
    return (
        <div
            className="has-[input:focus-visible]:outline-app-tint rounded-app-sm min-w-0 outline-none has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2"
            ref={ref}
        >
            {keyboardInput}
            <div className="relative" style={{ height, visibility: unmeasured ? "hidden" : undefined }}>
                <svg
                    aria-hidden
                    className="block w-full"
                    onPointerLeave={() => setHoverId(null)}
                    height={height}
                    viewBox={`0 0 ${chartWidth} ${height}`}
                    width="100%"
                >
                    {highlighted === -1 ? null : (
                        <ChartRect
                            pointerEvents="none"
                            fill="var(--color-app-fill)"
                            height={plotBottom - plotTop + 46}
                            rx={6}
                            width={geometry.barWidth + geometry.gap}
                            x={columnX(highlighted, geometry) - geometry.gap / 2}
                            y={plotTop - 34}
                        />
                    )}
                    {flow.bars.map((bar, index) => {
                        const x = columnX(index, geometry);
                        const yStart = yOf(bar.start);
                        const yEnd = yOf(bar.end);
                        const top = Math.min(yStart, yEnd);
                        const barHeight = Math.max(Math.abs(yStart - yEnd), bar.amount === 0 ? 0 : 1.5);
                        const selected = selectedKey !== null && selectedKey === barKeyOf(bar);
                        const label = labelOf(bar);
                        const amountLabel = barDisplayAmount(bar, formatAmount, formatSigned);
                        const interactive = bar.kind !== "kept";
                        const maxChars = Math.max(4, Math.min(16, Math.floor((geometry.barWidth - 4) / 6.4)));
                        const nameLines = labelLinesOf(label, maxChars);
                        return (
                            <g
                                data-flow-category={interactive && bar.categoryId !== null ? bar.categoryId : undefined}
                                data-flow-waterfall="bar"
                                key={bar.id}
                                onClick={interactive ? () => selectBar(bar) : undefined}
                                onPointerEnter={() => setHoverId(bar.id)}
                                style={{
                                    animationDelay: `${Math.min(index * 12, 96)}ms`,
                                    cursor: interactive ? "pointer" : "default",
                                }}
                                tabIndex={interactive ? -1 : undefined}
                            >
                                <rect
                                    fill="transparent"
                                    height={plotBottom - plotTop + 46}
                                    width={geometry.barWidth + geometry.gap}
                                    x={x - geometry.gap / 2}
                                    y={plotTop - 34}
                                />
                                <ChartRect
                                    fill={barFillOf(bar, categoryColor)}
                                    height={barHeight}
                                    rx={3}
                                    stroke={selected ? "var(--color-app-ink)" : "none"}
                                    strokeWidth={selected ? 1.5 : 0}
                                    width={geometry.barWidth}
                                    x={x}
                                    y={top}
                                />
                                {index < flow.bars.length - 1 ? (
                                    <ChartPath
                                        d={`M${x + geometry.barWidth} ${yEnd}H${columnX(index + 1, geometry)}`}
                                        fill="none"
                                        stroke="var(--color-app-muted)"
                                        strokeDasharray="3 2"
                                        strokeWidth={1.5}
                                    />
                                ) : null}
                                <text
                                    fill="var(--color-app-ink)"
                                    style={{
                                        fontFamily: "var(--font-mono)",
                                        fontSize: AMOUNT_FONT,
                                        fontWeight: 500,
                                    }}
                                    textAnchor="middle"
                                    x={x + geometry.barWidth / 2}
                                    y={Math.max(14, top - 8)}
                                >
                                    {amountLabel}
                                </text>
                                <text
                                    fill={
                                        highlighted === index || selected
                                            ? "var(--color-app-ink)"
                                            : "var(--color-app-muted)"
                                    }
                                    style={{
                                        fontFamily: "var(--font-app-sans)",
                                        fontSize: NAME_FONT,
                                        fontWeight: highlighted === index || selected ? 600 : 500,
                                    }}
                                    textAnchor="middle"
                                    x={x + geometry.barWidth / 2}
                                    y={height - 14 - (nameLines.length - 1) * 15}
                                >
                                    {nameLines.map((line, lineIndex) => (
                                        <tspan
                                            dy={lineIndex === 0 ? 0 : 15}
                                            key={lineIndex}
                                            x={x + geometry.barWidth / 2}
                                        >
                                            {line}
                                        </tspan>
                                    ))}
                                    {nameLines.length > 1 || label.length > maxChars ? <title>{label}</title> : null}
                                </text>
                            </g>
                        );
                    })}
                </svg>
            </div>
            <span className="sr-only" id={hintId}>
                {hint}
            </span>
            <table className="sr-only">
                <caption>{activeLabel}</caption>
                <tbody>
                    {flow.bars.map((bar) => (
                        <tr key={bar.id}>
                            <th scope="row">{labelOf(bar)}</th>
                            <td>{barDisplayAmount(bar, formatAmount, formatSigned)}</td>
                            <td>{formatAmount(bar.end)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
