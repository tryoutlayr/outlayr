import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import {
    Canvas,
    Circle as SkCircle,
    DashPathEffect,
    Group as SkGroup,
    LinearGradient,
    Path as SkPath,
    vec,
} from "@shopify/react-native-skia";
import { useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import type { AccessibilityActionEvent } from "react-native";
import { GestureDetector, usePanGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Text } from "@/components/text";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import type { RunwayMonth, RunwayRow } from "@/data/runway";
import { formatSignedAmount } from "@/domain/account-display";
import { monthAbbrevTitle, dayOfMonth } from "@/domain/dates";
import { currencySymbol, formatAmount, maskedAmount, numberLocale, symbolPrefix } from "@/domain/money";
import { buildRunwayChartGeometry, RUNWAY_CHART_HEIGHT } from "@/domain/runway-chart";
import type { RunwayDotKind } from "@/domain/runway-chart";
import { LARGEST_STANDARD_FONT_SCALE } from "@/hooks/use-accessibility-text-size";
import { useChartDraw, useChartPath } from "@/hooks/use-chart-draw";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { CHART_DASH, CHART_SCRUB, compactMagnitude } from "@/theme/chart";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { rowName } from "../labels";

const WEEKDAY_LONG = [
    "dates.weekdayLong.0",
    "dates.weekdayLong.1",
    "dates.weekdayLong.2",
    "dates.weekdayLong.3",
    "dates.weekdayLong.4",
    "dates.weekdayLong.5",
    "dates.weekdayLong.6",
] as const;

const MONTH_LONG = [
    "dates.monthLong.0",
    "dates.monthLong.1",
    "dates.monthLong.2",
    "dates.monthLong.3",
    "dates.monthLong.4",
    "dates.monthLong.5",
    "dates.monthLong.6",
    "dates.monthLong.7",
    "dates.monthLong.8",
    "dates.monthLong.9",
    "dates.monthLong.10",
    "dates.monthLong.11",
] as const;

const ACTIONS = [{ name: "increment" }, { name: "decrement" }] as const;
const DOT_RADIUS = 5;
const RING_RADIUS = 9;

interface RunwayChartProps {
    currency: string;
    hidden: boolean;
    month: RunwayMonth;
    onSelectDay: (day: number) => void;
    selectedDay: number | null;
    zone: LedgerZone;
}

/** Measures first: a plot laid out at width 0 would morph its line across the screen on every mount. */
export function RunwayChart(props: RunwayChartProps) {
    const [width, setWidth] = useState(0);
    return (
        <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ minHeight: RUNWAY_CHART_HEIGHT }}>
            {width > 0 ? <RunwayPlot {...props} width={width} /> : null}
        </View>
    );
}

function RunwayPlot({
    currency,
    hidden,
    month,
    onSelectDay,
    selectedDay,
    width,
    zone,
}: RunwayChartProps & { width: number }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const m3 = useMaterialColors();
    const { showCents } = useDisplaySettings().state;
    const animatedCharts = useSetting("animatedCharts");
    const reduceMotion = useReducedMotion();
    const animated = animatedCharts && !reduceMotion;
    const haptics = useHaptics();
    const android = Platform.OS === "android";
    const { fontScale: windowScale } = useWindowDimensions();
    const fontScale = Math.min(Math.max(1, windowScale), LARGEST_STANDARD_FONT_SCALE);
    const compact = (value: number, step: number) => {
        if (hidden) {
            return maskedAmount(currency);
        }
        const digits = compactMagnitude(value, numberLocale(language).decimal, step);
        const symbol = symbolPrefix(currencySymbol(currency));
        return digits.startsWith("-") ? `-${symbol}${digits.slice(1)}` : `${symbol}${digits}`;
    };
    const labels = {
        axis: (date: Date, first: boolean) => {
            const day = dayOfMonth(date, language, zone);
            return first ? `${monthAbbrevTitle(date, language, zone)} ${day}` : day;
        },
        grid: (value: number, step: number) => compact(value, step),
        low: (amount: number) =>
            t("runway.chart.low", {
                amount: hidden ? maskedAmount(currency) : formatSignedAmount(amount, currency, false, language),
            }),
        outflow: (row: RunwayRow) => rowName(row, t),
        payday: (amount: number) =>
            t("runway.chart.payday", {
                amount: hidden ? maskedAmount(currency) : formatAmount(amount, currency, false, language),
            }),
    };
    const geometry = buildRunwayChartGeometry({ fontScale, labels, month, width, zone });
    const dayCount = geometry.days.length;
    const selectedIndex = selectedDay === null ? -1 : geometry.days.findIndex((day) => day.dayOfMonth === selectedDay);
    const markerIndex = selectedIndex >= 0 ? selectedIndex : dayCount - 1;
    const markerDay = markerIndex >= 0 ? geometry.days[markerIndex] : undefined;
    const calendar = zonedCalendar(zone);
    const markerParts = markerDay === undefined ? null : calendar.parts(markerDay.date.getTime());
    const dateText =
        markerDay === undefined || markerParts === null
            ? ""
            : t("runway.chart.date", {
                  day: dayOfMonth(markerDay.date, language, zone),
                  month: t(MONTH_LONG[markerParts.month] ?? "dates.monthLong.0"),
                  weekday: t(WEEKDAY_LONG[markerParts.weekday] ?? "dates.weekdayLong.0"),
              });
    const valueText =
        markerDay === undefined
            ? ""
            : t("runway.chart.value", {
                  amount: hidden
                      ? t("log.amounts.hidden")
                      : formatSignedAmount(markerDay.close, currency, showCents, language),
                  date: dateText,
              });

    const draw = useChartDraw(animated);
    const pointCount = dayCount;
    const drawnLine = useChartPath(geometry.linePath, animated, pointCount);
    const drawnFill = useChartPath(geometry.areaPath, animated, pointCount);
    const activeDay = useSharedValue(-1);
    const labelOpacity = useAnimatedStyle(() => ({ opacity: draw.get() }));

    const pickIndex = (index: number) => {
        const day = geometry.days[index];
        if (day === undefined) {
            return;
        }
        onSelectDay(day.dayOfMonth);
        haptics("selection");
    };
    // Plain numbers: a worklet that captured `geometry` would copy every Date in it on each touch.
    const plotLeft = geometry.plot.left;
    const plotSpan = Math.max(1, geometry.plot.right - geometry.plot.left);
    const report = (xPos: number) => {
        "worklet";
        if (dayCount <= 0) {
            return;
        }
        const ratio = (xPos - plotLeft) / plotSpan;
        const index = Math.max(0, Math.min(dayCount - 1, Math.round(ratio * (dayCount - 1))));
        if (index !== activeDay.get()) {
            activeDay.set(index);
            scheduleOnRN(pickIndex, index);
        }
    };
    const tap = useTapGesture({
        maxDistance: 12,
        onActivate: (event) => {
            "worklet";
            activeDay.set(-1);
            report(event.x);
        },
    });
    const pan = usePanGesture({
        activeOffsetX: [-8, 8],
        failOffsetY: [-12, 12],
        // Not onBegin: that fires for a finger that is only starting to scroll the page.
        onActivate: (event) => {
            "worklet";
            activeDay.set(selectedIndex);
            report(event.x);
        },
        onFinalize: () => {
            "worklet";
            activeDay.set(-1);
        },
        onUpdate: (event) => {
            "worklet";
            report(event.x);
        },
        shouldCancelWhenOutside: false,
    });
    const gesture = useSimultaneousGestures(tap, pan);

    const step = (delta: number) => {
        if (dayCount <= 0) {
            return;
        }
        const from = selectedIndex >= 0 ? selectedIndex : dayCount - 1;
        const next = Math.max(0, Math.min(dayCount - 1, from + delta));
        if (next !== from || selectedIndex < 0) {
            pickIndex(next);
        }
    };
    const onAccessibilityAction = ({ nativeEvent }: AccessibilityActionEvent) => {
        step(nativeEvent.actionName === "increment" ? 1 : -1);
    };

    const gridPath = geometry.grid
        .map((gridLine) => `M ${geometry.plot.left} ${gridLine.y} L ${geometry.plot.right} ${gridLine.y}`)
        .join(" ");
    const aboveZero = { height: geometry.plot.zeroY, width, x: 0, y: 0 };
    const belowZero = {
        height: Math.max(0, geometry.height - geometry.plot.zeroY),
        width,
        x: 0,
        y: geometry.plot.zeroY,
    };
    const dotColor = (kind: RunwayDotKind) => {
        switch (kind) {
            case "reserve": {
                return colors.transfer;
            }
            case "income": {
                return colors.income;
            }
            case "outflow": {
                return android ? m3.primary : colors.overBudget;
            }
            default: {
                return colors.foreground;
            }
        }
    };
    const labelColor = {
        low: colors.foreground,
        outflow: dotColor("outflow"),
        payday: colors.income,
    };
    const marker = markerDay === undefined ? null : markerDay;
    const markerX = marker === null ? 0 : geometry.plot.x(markerIndex);
    const markerY = marker === null ? 0 : geometry.plot.y(marker.close);
    const hasMarkerDot = marker !== null && marker.dotKind !== null;

    return (
        <View
            accessibilityActions={[...ACTIONS]}
            accessibilityLabel={t("runway.chart.title")}
            accessibilityRole="adjustable"
            accessibilityValue={{ text: valueText }}
            accessible
            onAccessibilityAction={onAccessibilityAction}
            style={{ height: geometry.height }}
            testID="runway-chart"
        >
            <GestureDetector gesture={gesture}>
                <View collapsable={false} style={{ height: geometry.height, width }}>
                    <Canvas pointerEvents="none" style={{ height: geometry.height, width }}>
                        <SkPath
                            color={withAlpha(colors.foreground, 0.18)}
                            path={gridPath}
                            strokeWidth={1}
                            style="stroke"
                        >
                            <DashPathEffect intervals={[...CHART_DASH.reference]} />
                        </SkPath>

                        <SkGroup clip={aboveZero}>
                            <SkPath opacity={draw} path={drawnFill}>
                                <LinearGradient
                                    colors={[withAlpha(colors.income, 0.24), withAlpha(colors.income, 0)]}
                                    end={vec(0, geometry.plot.bottom)}
                                    positions={[0, 1]}
                                    start={vec(0, geometry.plot.top)}
                                />
                            </SkPath>
                        </SkGroup>
                        <SkGroup clip={belowZero}>
                            <SkPath color={withAlpha(colors.overBudget, 0.28)} opacity={draw} path={drawnFill} />
                        </SkGroup>

                        <SkPath
                            color={colors.foreground}
                            end={draw}
                            path={drawnLine}
                            strokeWidth={2.5}
                            style="stroke"
                        />

                        {geometry.days[0]?.dotKind === null ? (
                            <SkCircle
                                color={colors.foreground}
                                cx={geometry.plot.x(0)}
                                cy={geometry.plot.y(geometry.days[0].close)}
                                r={DOT_RADIUS - 1}
                            />
                        ) : null}
                        {geometry.dots.map((dot) => (
                            <SkGroup key={dot.dayIndex} opacity={draw}>
                                <SkCircle color={colors.background} cx={dot.x} cy={dot.y} r={DOT_RADIUS + 2.5} />
                                <SkCircle color={dotColor(dot.kind)} cx={dot.x} cy={dot.y} r={DOT_RADIUS} />
                            </SkGroup>
                        ))}

                        {selectedIndex < 0 || marker === null ? null : (
                            <>
                                <SkPath
                                    color={withAlpha(colors.foreground, 0.55)}
                                    path={`M ${markerX} ${geometry.plot.top - CHART_SCRUB.ruleOvershoot} L ${markerX} ${geometry.plot.bottom + CHART_SCRUB.ruleOvershoot}`}
                                    strokeWidth={CHART_SCRUB.ruleWidth}
                                    style="stroke"
                                />
                                {hasMarkerDot ? null : (
                                    <SkCircle color={colors.background} cx={markerX} cy={markerY} r={DOT_RADIUS + 1} />
                                )}
                                <SkCircle
                                    color={colors.foreground}
                                    cx={markerX}
                                    cy={markerY}
                                    r={hasMarkerDot ? RING_RADIUS : DOT_RADIUS + 1}
                                    strokeWidth={1.8}
                                    style="stroke"
                                />
                            </>
                        )}
                    </Canvas>

                    <Animated.View
                        importantForAccessibility="no-hide-descendants"
                        pointerEvents="none"
                        style={[StyleSheet.absoluteFill, labelOpacity]}
                    >
                        {geometry.grid.map((line) =>
                            line.labelRect === null ? null : (
                                <Text
                                    className="text-micro font-mono"
                                    key={`grid:${line.value}`}
                                    maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                                    numberOfLines={1}
                                    style={{
                                        color: colors.muted,
                                        left: line.labelRect.left,
                                        position: "absolute",
                                        top: line.labelRect.top,
                                    }}
                                >
                                    {line.label}
                                </Text>
                            )
                        )}
                        {geometry.labels.map((label) => (
                            <Text
                                className="font-sans-semibold text-micro"
                                key={
                                    label.id === "payday" ? `payday:${label.text}:${label.left}:${label.top}` : label.id
                                }
                                maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                                numberOfLines={1}
                                style={{
                                    color: labelColor[label.id],
                                    left: label.left,
                                    position: "absolute",
                                    top: label.top,
                                }}
                            >
                                {label.text}
                            </Text>
                        ))}
                        {geometry.axis.map((tick) => (
                            <Text
                                className="text-micro font-mono"
                                key={tick.key}
                                maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                                numberOfLines={1}
                                style={{
                                    color: colors.muted,
                                    left: tick.left,
                                    position: "absolute",
                                    top: tick.top,
                                }}
                            >
                                {tick.label}
                            </Text>
                        ))}
                    </Animated.View>
                </View>
            </GestureDetector>
        </View>
    );
}
