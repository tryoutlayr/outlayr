import { Canvas, Circle as SkCircle, Path as SkPath } from "@shopify/react-native-skia";
import { use, useState } from "react";
import { View } from "react-native";
import type { AccessibilityActionEvent } from "react-native";
import {
    GestureDetector,
    useExclusiveGestures,
    useLongPressGesture,
    usePanGesture,
    useSimultaneousGestures,
    useTapGesture,
} from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { AmountsHiddenContext, HeroNumber } from "@/components/amount-text";
import { MonoLabel } from "@/components/mono-label";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useNetWorth } from "@/data/accounts";
import type { DebtsScreenOverview } from "@/data/debts";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { formatSignedAmount } from "@/domain/account-display";
import { formatDayMonth, monthAbbrevTitle } from "@/domain/dates";
import { formatAmount, maskedAmount } from "@/domain/money";
import type { NetWorthSeriesPoint } from "@/domain/net-worth-series";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { dueStripWording } from "@/screens/debts/debts-wording";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";

const BAR_HEIGHT = 6;
const BAR_GAP = 2;
const CAPTION_GAP = 6;
const CHART_HEIGHT = 96;
const CHART_LABEL_HEIGHT = 14;
const PAD_TOP = 8;
const PAD_BOTTOM = 6;
const FADE_MS = 150;
const HOLD_MS = 300;
const TICK_MIN_GAP = 36;
const SWATCH = 6;
const ACTIONS = [{ name: "increment" }, { name: "decrement" }] as const;

interface NetHeaderProps {
    currency: string;
    db: Database;
    debts: DebtsScreenOverview;
    /** iOS keeps a tap fallback for the SwiftUI List host, where the RN long press may not reach the header. */
    tapToExpand?: boolean;
}

interface Segment {
    caption: string;
    color: string;
    value: number;
}

interface Tick {
    index: number;
    label: string;
}

function monthTicks(points: readonly NetWorthSeriesPoint[], language: Language): Tick[] {
    const ticks: Tick[] = [];
    let last = -1;
    for (const [index, point] of points.entries()) {
        const date = new Date(`${point.date}T12:00:00`);
        const month = date.getMonth() + date.getFullYear() * 12;
        if (month !== last) {
            ticks.push({ index, label: monthAbbrevTitle(date, language) });
            last = month;
        }
    }
    return ticks;
}

// Dropped by distance, not by count: a fixed number of slots lands two labels on one spot on a long series.
function spreadTicks(ticks: readonly Tick[], x: (index: number) => number): (Tick & { left: number })[] {
    const kept: (Tick & { left: number })[] = [];
    for (const tick of ticks) {
        const left = x(tick.index);
        const previous = kept.at(-1);
        if (previous !== undefined && left - previous.left < TICK_MIN_GAP) {
            continue;
        }
        kept.push({ ...tick, left });
    }
    return kept;
}

function shiftedMonth(dateKey: string, delta: number): Date {
    const from = new Date(`${dateKey}T12:00:00`);
    const monthStart = new Date(from.getFullYear(), from.getMonth() + delta, 1, 12);
    const lastDay = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0).getDate();
    monthStart.setDate(Math.min(from.getDate(), lastDay));
    return monthStart;
}

function nearestIndex(points: readonly NetWorthSeriesPoint[], target: Date): number {
    const targetMs = target.getTime();
    let best = 0;
    let bestGap = Number.POSITIVE_INFINITY;
    for (const [index, point] of points.entries()) {
        const gap = Math.abs(new Date(`${point.date}T12:00:00`).getTime() - targetMs);
        if (gap < bestGap) {
            best = index;
            bestGap = gap;
        }
    }
    return best;
}

function changeToneClass(change: number): string {
    if (change > 0) {
        return "text-income";
    }
    if (change < 0) {
        return "text-over-budget";
    }
    return "text-muted";
}

interface NetSummary {
    amount: number;
    amountText: string;
    /** The "since then" figure reads as approximate when either end of it is. */
    changeApprox: boolean;
    changeText: string;
    changeTone: string;
    comingBack: string;
    /** The scrubbed point's own exactness, or the totals' one on the live figure. */
    exact: boolean;
    eyebrow: string;
    goingOut: string;
    scrubbed: boolean;
    yours: string;
}

function summarize({
    currency,
    debts,
    hidden,
    language,
    liveEyebrow,
    selected,
    series,
    showCents,
    t,
}: {
    currency: string;
    debts: DebtsScreenOverview;
    hidden: boolean;
    language: Language;
    liveEyebrow: string;
    selected: number | null;
    series: readonly NetWorthSeriesPoint[];
    showCents: boolean;
    t: TranslateFn;
}): NetSummary {
    const money = (value: number) =>
        hidden ? maskedAmount(currency) : formatAmount(value, currency, showCents, language);
    const signed = (value: number) =>
        hidden ? maskedAmount(currency) : formatSignedAmount(value, currency, showCents, language);
    const net = debts.inAccounts + debts.owedToYouTotal - debts.youOweTotal;
    const today = series.at(-1);
    const scrubbed = selected !== null && selected < series.length;
    const shown = scrubbed ? series[selected] : today;
    const amount = scrubbed && shown !== undefined ? shown.value : net;
    const change = scrubbed && shown !== undefined && today !== undefined ? today.value - shown.value : 0;
    const endsExact = shown !== undefined && today !== undefined && shown.exact && today.exact;
    return {
        amount,
        amountText: signed(amount),
        changeApprox: scrubbed && !endsExact,
        changeText: hidden
            ? maskedAmount(currency)
            : `${change > 0 ? "+" : ""}${formatSignedAmount(change, currency, showCents, language)}`,
        changeTone: changeToneClass(change),
        comingBack: t("accounts.net.comingBack", { amount: money(debts.owedToYouTotal) }),
        exact: scrubbed && shown !== undefined ? shown.exact : debts.exact && debts.assetsExact,
        eyebrow:
            scrubbed && shown !== undefined
                ? `${formatDayMonth(shown.date, language)} ${shown.date.slice(0, 4)}`
                : liveEyebrow,
        goingOut: t("accounts.net.goingOut", { amount: money(debts.youOweTotal) }),
        scrubbed,
        yours: t("accounts.net.yours", { amount: signed(debts.inAccounts) }),
    };
}

interface NetAmountProps {
    amount: number;
    currency: string;
    exact: boolean;
    eyebrow: string;
}

export function NetAmount({ amount, currency, exact, eyebrow }: NetAmountProps) {
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    return (
        <>
            <MonoLabel>{eyebrow}</MonoLabel>
            <View className="flex-row items-baseline gap-2 pt-1">
                {hidden ? (
                    <Text className="text-muted tracking-hero text-hero font-sans tabular-nums">
                        {maskedAmount(currency)}
                    </Text>
                ) : (
                    <HeroNumber
                        amount={amount}
                        code={currency}
                        showCents={showCents}
                        sign={amount < 0 ? "-" : ""}
                        still={amount === 0}
                        toneClass="text-foreground"
                    />
                )}
                {exact ? null : <Text className="text-subtle text-label font-sans-semibold">{`${currency}?`}</Text>}
            </View>
        </>
    );
}

export function NetHeader({ currency, db, debts, tapToExpand = false }: NetHeaderProps) {
    const t = useTranslation();
    const colors = useColors();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const haptics = useHaptics();
    const zone = useLedgerZone(db);
    const nowMs = useNow();
    const { series } = useNetWorth(db, nowMs);

    const [width, setWidth] = useState(0);
    const [captionHeight, setCaptionHeight] = useState(CHART_LABEL_HEIGHT);
    const [expanded, setExpanded] = useState(false);
    const [selected, setSelected] = useState<number | null>(null);

    const progress = useSharedValue(0);
    const armed = useSharedValue(0);
    const expandedShared = useSharedValue(0);

    useMirror([expanded], ([isExpanded]) => {
        progress.value = withTiming(isExpanded ? 1 : 0, { duration: FADE_MS });
        expandedShared.value = isExpanded ? 1 : 0;
    });

    const scrubbable = series.length >= 2;
    const summary = summarize({
        currency,
        debts,
        hidden,
        language,
        liveEyebrow: t("accounts.net.eyebrow"),
        selected,
        series,
        showCents,
        t,
    });
    const { amount, amountText, changeApprox, changeText, changeTone, exact, eyebrow, scrubbed } = summary;

    const segments: Segment[] = [
        { caption: summary.yours, color: colors.foreground, value: debts.inAccounts },
        { caption: summary.comingBack, color: withAlpha(colors.foreground, 0.35), value: debts.owedToYouTotal },
        { caption: summary.goingOut, color: colors.overBudget, value: debts.youOweTotal },
    ];
    // An overdrawn ledger is no slice of the bar, but its caption still says what it holds.
    const barSegments = segments.filter((segment) => segment.value > 0);

    // The worklet captures only the count: a years-long daily series would be copied to the UI thread each render.
    const pointCount = series.length;
    const report = (x: number) => {
        "worklet";
        if (pointCount < 2 || width <= 0) {
            return;
        }
        if (armed.get() !== 1 && !(tapToExpand && expandedShared.get() === 1)) {
            return;
        }
        const step = width / (pointCount - 1);
        const index = Math.max(0, Math.min(pointCount - 1, Math.round(x / step)));
        scheduleOnRN(setSelected, index);
    };

    const hold = useLongPressGesture({
        minDuration: HOLD_MS,
        onActivate: () => {
            if (series.length < 2) {
                return;
            }
            armed.value = 1;
            setExpanded(true);
            haptics("selection");
        },
        runOnJS: true,
    });
    const pan = usePanGesture({
        activeOffsetX: [-8, 8],
        onBegin: () => {
            "worklet";
            armed.set(0);
        },
        onFinalize: () => {
            "worklet";
            armed.set(0);
            scheduleOnRN(setSelected, null);
            if (!tapToExpand) {
                scheduleOnRN(setExpanded, false);
            }
        },
        onUpdate: (event) => {
            "worklet";
            report(event.x);
        },
    });
    const tap = useTapGesture({
        enabled: tapToExpand && scrubbable,
        // A drag across the open chart is a scrub, not a tap that closes it.
        maxDistance: 10,
        // Past the hold threshold the press belongs to the long press, not a toggle.
        maxDuration: HOLD_MS,
        onActivate: () => {
            setExpanded((current) => !current);
            setSelected(null);
        },
        runOnJS: true,
    });
    const gesture = useExclusiveGestures(tap, useSimultaneousGestures(hold, pan));

    const barStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
    const chartStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
    // Captions wrap, so their measured height, not a fixed label line, is what the collapsed box owes them.
    const collapsedHeight = BAR_HEIGHT + CAPTION_GAP + captionHeight;
    const expandedHeight = CHART_HEIGHT + CHART_LABEL_HEIGHT;
    const boxStyle = useAnimatedStyle(() => ({
        height: collapsedHeight + (expandedHeight - collapsedHeight) * progress.value,
    }));

    const stepMonth = (delta: number) => {
        if (series.length < 2) {
            return;
        }
        const lastIndex = series.length - 1;
        const from = selected ?? lastIndex;
        const fromPoint = series[from];
        if (fromPoint === undefined) {
            return;
        }
        if (delta > 0 && selected === null) {
            return;
        }
        const target = shiftedMonth(fromPoint.date, delta);
        const index = nearestIndex(series, target);
        const lastDate = series[lastIndex]?.date ?? fromPoint.date;
        const pastLast = index >= lastIndex || target.getTime() > new Date(`${lastDate}T12:00:00`).getTime();
        setExpanded(true);
        setSelected(pastLast ? null : index);
    };

    const onAction = ({ nativeEvent }: AccessibilityActionEvent) => {
        stepMonth(nativeEvent.actionName === "increment" ? 1 : -1);
    };

    const ticks = monthTicks(series, language);
    const geometry = chartGeometry(series, scrubbed && selected !== null ? selected : null, width);
    const placedTicks = geometry === null ? [] : spreadTicks(ticks, geometry.x);
    const chartLine = geometry === null ? "" : geometry.line;
    const chartPrefix = geometry === null ? "" : geometry.prefix;
    const label = `${eyebrow}, ${amountText}`;
    const approx = (text: string, approximate: boolean) => (approximate ? `${text} ${currency}?` : text);
    const spokenValue = scrubbed
        ? `${approx(amountText, !exact)}, ${approx(t("accounts.net.sinceThen", { amount: changeText }), changeApprox)}`
        : [approx(amountText, !exact), summary.yours, summary.comingBack, summary.goingOut].join(", ");
    const { due } = debts;
    const dueWording = due === null ? null : dueStripWording(due, debts, { language, t, zone });

    return (
        <View style={{ paddingBottom: 4, paddingHorizontal: 16, paddingTop: 8 }}>
            <View
                accessibilityActions={scrubbable ? [...ACTIONS] : undefined}
                accessibilityHint={scrubbable ? t("accounts.net.a11y.hold") : undefined}
                accessibilityLabel={label}
                accessibilityRole="adjustable"
                accessibilityValue={{ text: spokenValue }}
                accessible
                onAccessibilityAction={scrubbable ? onAction : undefined}
            >
                <NetAmount amount={amount} currency={currency} exact={exact} eyebrow={eyebrow} />
                {scrubbed ? (
                    <View className="flex-row flex-wrap items-baseline gap-1 pt-1">
                        <Text className={`text-label font-sans-medium tabular-nums ${changeTone}`}>
                            {t("accounts.net.sinceThen", { amount: changeText })}
                        </Text>
                        {changeApprox ? (
                            <Text className="text-subtle text-label font-sans-semibold">{`${currency}?`}</Text>
                        ) : null}
                    </View>
                ) : null}
                <GestureDetector gesture={gesture}>
                    <Animated.View collapsable={false} style={boxStyle}>
                        <Animated.View pointerEvents={expanded ? "none" : "auto"} style={[styles.absolute, barStyle]}>
                            <View className="flex-row" style={{ gap: BAR_GAP, height: BAR_HEIGHT }}>
                                {barSegments.map((segment) => (
                                    <View
                                        key={segment.caption}
                                        style={{
                                            backgroundColor: segment.color,
                                            borderRadius: BAR_HEIGHT / 2,
                                            flexBasis: 0,
                                            flexGrow: segment.value,
                                        }}
                                    />
                                ))}
                            </View>
                            <View
                                className="flex-row flex-wrap items-center"
                                onLayout={(event) => setCaptionHeight(event.nativeEvent.layout.height)}
                                style={{ columnGap: 12, marginTop: CAPTION_GAP, rowGap: 2 }}
                            >
                                {segments.map((segment) => (
                                    <View className="flex-row items-center gap-1.5" key={segment.caption}>
                                        <View
                                            style={{
                                                backgroundColor: segment.color,
                                                borderRadius: SWATCH / 2,
                                                height: SWATCH,
                                                width: SWATCH,
                                            }}
                                        />
                                        <MonoLabel className="text-micro" numberOfLines={1}>
                                            {segment.caption}
                                        </MonoLabel>
                                    </View>
                                ))}
                            </View>
                        </Animated.View>
                        <Animated.View
                            pointerEvents={expanded ? "auto" : "none"}
                            style={[styles.absolute, chartStyle]}
                            onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
                        >
                            {width > 0 && geometry !== null ? (
                                <Canvas pointerEvents="none" style={{ height: CHART_HEIGHT, width }}>
                                    <SkPath
                                        color={withAlpha(colors.foreground, 0.3)}
                                        path={chartLine}
                                        strokeWidth={2}
                                        style="stroke"
                                    />
                                    <SkPath
                                        color={colors.foreground}
                                        path={chartPrefix}
                                        strokeWidth={2}
                                        style="stroke"
                                    />
                                    {geometry.marker === null ? null : (
                                        <SkCircle
                                            color={colors.foreground}
                                            cx={geometry.marker.x}
                                            cy={geometry.marker.y}
                                            r={3.5}
                                        />
                                    )}
                                </Canvas>
                            ) : null}
                            <View style={{ height: CHART_LABEL_HEIGHT }}>
                                {placedTicks.map((tick) => (
                                    <View
                                        className="absolute items-center"
                                        key={`${tick.label}-${tick.index}`}
                                        style={{ left: Math.max(0, tick.left - 14), width: 28 }}
                                    >
                                        <MonoLabel className="text-micro" numberOfLines={1}>
                                            {tick.label}
                                        </MonoLabel>
                                    </View>
                                ))}
                            </View>
                        </Animated.View>
                    </Animated.View>
                </GestureDetector>
            </View>
            {due === null || dueWording === null ? null : (
                <DueStrip currency={currency} due={due} hidden={hidden} showCents={showCents} wording={dueWording} />
            )}
        </View>
    );
}

function DueStrip({
    currency,
    due,
    hidden,
    showCents,
    wording: { overdue, summary, title },
}: {
    currency: string;
    due: NonNullable<DebtsScreenOverview["due"]>;
    hidden: boolean;
    showCents: boolean;
    wording: ReturnType<typeof dueStripWording>;
}) {
    const { language } = useLanguage();
    return (
        <View
            accessibilityLabel={`${title}, ${summary}`}
            accessibilityValue={{
                text: hidden ? maskedAmount(currency) : formatSignedAmount(due.total, currency, showCents, language),
            }}
            accessible
            className="flex-row items-center gap-4 pt-3"
        >
            <View className="flex-1">
                <MonoLabel>{title}</MonoLabel>
                <Text className={overdue ? "text-body text-expense" : "text-body text-foreground"} numberOfLines={2}>
                    {summary}
                </Text>
            </View>
            {due.exact ? null : <Text className="text-label text-muted font-sans-semibold">{`${currency}?`}</Text>}
            <Text className="text-body text-foreground font-sans-medium tabular-nums" numberOfLines={1}>
                {hidden ? maskedAmount(currency) : formatSignedAmount(due.total, currency, showCents, language)}
            </Text>
        </View>
    );
}

interface ChartGeometry {
    line: string;
    marker: { x: number; y: number } | null;
    prefix: string;
    x: (index: number) => number;
}

function chartGeometry(
    points: readonly NetWorthSeriesPoint[],
    markerIndex: number | null,
    width: number
): ChartGeometry | null {
    if (width <= 0 || points.length < 2) {
        return null;
    }
    const values = points.map((point) => point.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const pad = (high - low) * 0.08 || 1;
    const top = high + pad;
    const bottom = low - pad;
    const span = Math.max(1, top - bottom);
    const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
    const x = (index: number) => (index / (points.length - 1)) * width;
    const y = (value: number) => PAD_TOP + ((top - value) / span) * plotHeight;
    const path = (from: number, to: number) =>
        points
            .slice(from, to + 1)
            .map((point, offset) => {
                const index = from + offset;
                return `${offset === 0 ? "M" : "L"} ${x(index)} ${y(point.value)}`;
            })
            .join(" ");
    const point = markerIndex === null ? undefined : points[markerIndex];
    return {
        line: path(0, points.length - 1),
        marker: point === undefined || markerIndex === null ? null : { x: x(markerIndex), y: y(point.value) },
        prefix: path(0, markerIndex ?? points.length - 1),
        x,
    };
}

const styles = {
    absolute: { bottom: 0, left: 0, position: "absolute" as const, right: 0, top: 0 },
};
