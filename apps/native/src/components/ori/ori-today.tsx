import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { Href } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { AccessibilityInfo, Keyboard, Pressable, ScrollView, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSetting } from "@/contexts/display-settings-context";
import type { DuePayment } from "@/data/due-payments";
import { daysLeftInWindow } from "@/domain/budget-math";
import { formatSentenceDate, monthAbbrevTitle, paymentDay } from "@/domain/dates";
import type { Dismissal, OriToday, TodayChange, TodayMatter } from "@/domain/ori-today";
import {
    LARGEST_TITLE_FONT_SCALE,
    useTitleLineHeight,
    useAccessibilityTextSize,
} from "@/hooks/use-accessibility-text-size";
import { useKeyboardHeight, useArrivingKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useTranslation, useLanguage } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { FittingExamples } from "./ori-examples";
import { AFTER_SLIDE, OriSlot, QUICK_IN, useOriMeasure } from "./ori-stage";
import { useOriMoney } from "./use-ori-money";

const ORI_SIZE = 56;
/** What the math pushes down slides there with it. */
const SLIDE = LinearTransition.duration(240);
/** Clears the saved message, which on a short screen would sit on the sentence. */
const UNDER_NOTICE = 52;
/** Any larger and the small print outgrows the sentence it explains, and a short word breaks in two. */
const LARGEST_DETAIL_FONT_SCALE = 2;

type Opening = Exclude<OriToday, { kind: "nothing" }>;
type Short = Extract<TodayMatter, { kind: "short" }>;
export interface TodayProps {
    result: OriToday | null;
    mathOpen?: boolean;
    /** The saved message is over the top of the screen. */
    noticeShown?: boolean;
    onChange: (change: TodayChange, title: string) => void;
    onDismiss: (dismiss: Dismissal) => void;
}
interface Actions extends Pick<TodayProps, "onChange" | "onDismiss"> {
    onOpen: (href: Href) => void;
}
interface Words {
    title: string;
    line?: string;
    highlight?: string;
    summary?: string;
    leading?: string;
    detail?: string;
}

export function dueHref(due: DuePayment): Href {
    return due.kind === "cuota"
        ? { params: { planId: due.planId }, pathname: "/installments/[planId]" }
        : { params: { accountId: due.accountId }, pathname: "/accounts/[accountId]" };
}

/** Where what the matter is about lives in the app. */
export function matterHref(matter: TodayMatter): Href {
    switch (matter.kind) {
        case "short": {
            return "/runway";
        }
        case "due": {
            return dueHref(matter.due);
        }
        case "charge": {
            return { params: { id: matter.charge.bill.id }, pathname: "/transactions/[id]" };
        }
        default: {
            const { budget } = matter;
            return budget.main ? "/balances/overall" : { params: { id: budget.id }, pathname: "/balances/[id]" };
        }
    }
}

const weekdays = [
    "dates.weekdayLong.0",
    "dates.weekdayLong.1",
    "dates.weekdayLong.2",
    "dates.weekdayLong.3",
    "dates.weekdayLong.4",
    "dates.weekdayLong.5",
    "dates.weekdayLong.6",
] as const;

function useWording(result: Opening, zone: LedgerZone) {
    const { shown } = useOriMoney();
    const hidden = useSetting("hideAmounts");
    const t = useTranslation();
    const { language } = useLanguage();
    const { currency, now, fact } = result;
    const { parts, startOfDay } = zonedCalendar(zone);
    const today = startOfDay(now);
    const weekday = (date: Date) => t(weekdays[parts(date.getTime()).weekday] ?? "dates.weekdayLong.0");
    const spelled = (date: Date) =>
        language === "en"
            ? `${weekday(date)}, ${monthAbbrevTitle(date, language, zone)} ${parts(date.getTime()).date}`
            : `${weekday(date)} ${formatSentenceDate(date, language, zone)}`;
    // A lone "25." on the last line reads as a mistake.
    const dated = (date: Date) => spelled(date).replace(/ (?=\S+$)/u, "\u00A0");
    const when = (date: Date) => paymentDay(date, now, language, zone).when;
    const nameOf = (name: string) => name || t("today.payment");
    const money = (amount: number) => shown(amount, currency);

    const describe = (matter: TodayMatter): Words => {
        if (matter.kind === "short") {
            const { row, exact, payday } = matter;
            const amount = money(-row.balance) + (exact ? "" : ` ${currency}?`);
            const name = row.source.kind === "reserve" ? t("runway.reserveName") : row.name;
            const named = hidden ? "today.shortHidden" : "today.short";
            const unnamed = hidden ? "today.shortDayHidden" : "today.shortDay";
            const key = name ? named : unnamed;
            return {
                title: t(key, { amount, name, weekday: weekday(row.date) }),
                highlight: hidden ? undefined : amount,
                line: t("today.payday", { date: dated(payday) }),
            };
        }
        if (matter.kind === "charge") {
            const { charge } = matter;
            const amount = shown(charge.amount, charge.currency);
            const name = nameOf(charge.name);
            return {
                title: t(hidden ? "today.chargeHidden" : "today.charge", { amount, name, when: when(charge.date) }),
                line: charge.account ? t("today.account", { name: charge.account }) : undefined,
                leading: name,
                summary: [hidden ? null : amount, when(charge.date)].filter(Boolean).join(" "),
            };
        }
        if (matter.kind === "due") {
            const { due } = matter;
            return {
                title: t(due.dueOn < today ? "today.overdue" : "today.due", {
                    name: nameOf(due.name),
                    when: when(due.dueOn),
                }),
                line: hidden
                    ? dated(due.dueOn)
                    : t("today.dueAmount", { amount: shown(due.amount, due.currency), date: dated(due.dueOn) }),
            };
        }
        const { budget } = matter;
        const { amount, spent, name, window } = budget;
        const percent = Math.round((100 * spent) / amount);
        const detail =
            hidden || amount <= 0
                ? undefined
                : t("today.spent", {
                      amount: shown(amount, budget.currency),
                      spent: shown(spent, budget.currency),
                      percent,
                  });
        if (matter.kind === "overBudget") {
            return {
                title: t(hidden ? "today.overHidden" : "today.over", {
                    name,
                    amount: shown(spent - amount, budget.currency),
                }),
                line: detail,
            };
        }
        const line = hidden
            ? undefined
            : t("today.left", { amount: shown(amount - spent, budget.currency), count: daysLeftInWindow(window, now) });
        const hiddenTitle = percent < 80 ? "today.budgetName" : "today.paceHidden";
        return {
            title: t(hidden ? hiddenTitle : "today.pace", {
                name,
                percent,
            }),
            line,
            leading: name,
            summary: line,
            detail,
        };
    };

    const clear = (): Words => {
        const next = result.kind === "clear" ? result.next : null;
        return {
            title: t(result.kind === "clear" && !result.calm ? "today.done" : "today.clear"),
            line: next
                ? t(hidden ? "today.nextHidden" : "today.next", {
                      name: nameOf(next.name),
                      amount: shown(next.amount, next.currency),
                      date: dated(next.date),
                  })
                : undefined,
        };
    };
    const lastWeek = () => {
        if (!fact || hidden) {
            return null;
        }
        const difference = fact.spent - fact.priorSpent;
        const change = difference < 0 ? "today.weekLess" : "today.weekMore";
        const comparison = difference === 0 ? "today.weekSame" : change;
        const key = fact.priorEntries === 0 ? "today.week" : comparison;
        const top = fact.topCategory;
        return [
            t(key, { spent: money(fact.spent), diff: money(Math.abs(difference)) }),
            top ? t("today.top", { name: top.name, amount: money(top.amount) }) : null,
        ]
            .filter(Boolean)
            .join(" ");
    };
    return { clear, dated, describe, hidden, lastWeek, money, nameOf, shown, t, weekday, when };
}
type Wording = ReturnType<typeof useWording>;

function Detail({ className, ...props }: ComponentProps<typeof Text>) {
    return (
        <Text
            className={cn("text-callout text-foreground", className)}
            maxFontSizeMultiplier={LARGEST_DETAIL_FONT_SCALE}
            {...props}
        />
    );
}

function MatterActions({
    matter,
    words,
    onOpen,
    onDismiss,
    onChange,
}: { matter: TodayMatter; words: Wording } & Actions) {
    const { t, shown, weekday, dated, nameOf, hidden } = words;
    const links: { label: string; press: () => void }[] = [];
    let primary: { label: string; press: () => void } | null = null;
    if (matter.kind === "short") {
        const runway = { label: t("today.runway"), press: () => onOpen(matterHref(matter)) };
        const { move, payday, row } = matter;
        if (move) {
            primary = {
                label: t("today.pay", { weekday: weekday(payday) }),
                press: () =>
                    onChange(
                        { kind: "move", bill: move, payday },
                        t("today.moved", { date: dated(payday), name: nameOf(row.name) })
                    ),
            };
            links.push(runway);
        } else {
            primary = runway;
        }
    } else if (matter.kind === "due") {
        const { due } = matter;
        primary = { label: t(`today.${due.kind}`), press: () => onOpen(matterHref(matter)) };
    } else if (matter.kind === "charge") {
        const { bill, name } = matter.charge;
        if (bill.recurringType !== RECURRING_TYPE.none) {
            links.push({
                label: t("today.cancel"),
                press: () => onChange({ kind: "cancel", bill }, t("today.ended", { name: nameOf(name) })),
            });
        }
    } else {
        const { budget } = matter;
        const purchases = { label: t("today.purchases"), press: () => onOpen(matterHref(matter)) };
        if (matter.kind === "budget" && matter.raise !== null && !hidden) {
            const amount = matter.raise;
            const label = shown(amount, budget.currency);
            primary = {
                label: t("today.raise", { amount: label }),
                press: () =>
                    onChange(
                        { kind: "raise", budget, amount },
                        t("today.raised", { name: budget.name, amount: label })
                    ),
            };
            links.push(purchases);
        } else {
            primary = purchases;
        }
    }
    const quiet = matter.kind === "budget" || matter.kind === "charge";
    links.push({ label: t(quiet ? "today.got" : "today.later"), press: () => onDismiss(matter.dismiss) });
    return (
        <Animated.View className="gap-1 pt-2" layout={SLIDE}>
            {primary ? (
                <Button
                    accessibilityLabel={primary.label}
                    accessibilityRole="button"
                    className="rounded-full"
                    fullWidth
                    onPress={primary.press}
                    size="lg"
                    variant="primary"
                >
                    <Text
                        adjustsFontSizeToFit
                        className="font-sans-medium text-primary-foreground shrink text-[18px]"
                        numberOfLines={1}
                    >
                        {primary.label}
                    </Text>
                </Button>
            ) : null}
            <View className="flex-row flex-wrap justify-center gap-x-6">
                {links.map(({ label, press }, index) => (
                    <Pressable
                        accessibilityLabel={label}
                        accessibilityRole="button"
                        key={label}
                        onPress={press}
                        className="min-h-11 max-w-full min-w-11 justify-center active:opacity-60"
                    >
                        <Detail
                            adjustsFontSizeToFit
                            className={cn(
                                "text-center",
                                index === links.length - 1 ? "text-muted" : "font-sans-semibold"
                            )}
                            numberOfLines={1}
                        >
                            {label}
                        </Detail>
                    </Pressable>
                ))}
            </View>
        </Animated.View>
    );
}

function Breakdown({ matter, words }: { matter: Short; words: Wording }) {
    const { t, money, hidden, weekday, nameOf } = words;
    const { math } = matter;
    const large = useAccessibilityTextSize();
    const signed = (amount: number) => (amount > 0 && !hidden ? "+" : "") + money(amount);
    const entries = [
        { id: "today", name: t("today.have"), value: money(matter.spending) },
        ...math.rows.map((row) => ({
            id: row.id,
            name: `${row.source.kind === "reserve" ? t("runway.reserveName") : nameOf(row.name)} · ${weekday(
                row.date
            )}`,
            value: signed(row.amount),
        })),
        ...(math.more
            ? [{ id: "more", name: t("today.more", { count: math.more.count }), value: signed(math.more.amount) }]
            : []),
    ];
    return (
        <Animated.View entering={AFTER_SLIDE} className="gap-2">
            {entries.map((entry) => (
                <View key={entry.id} className={cn("justify-between", !large && "flex-row gap-2")}>
                    <Detail className={cn(!large && "flex-1")}>{entry.name}</Detail>
                    <Detail className="tabular-nums">{entry.value}</Detail>
                </View>
            ))}
            <View className={cn("border-border justify-between border-t pt-2", !large && "flex-row gap-2")}>
                <Detail className={cn("font-sans-bold", !large && "flex-1")}>{t("today.before")}</Detail>
                <Detail className="text-danger font-sans-bold">
                    {hidden ? money(matter.row.balance) : t("today.missing", { amount: money(-matter.row.balance) })}
                </Detail>
            </View>
        </Animated.View>
    );
}

function Headline({ title, highlight }: Words) {
    const lineHeight = useTitleLineHeight(34);
    useMirror([title], ([sentence]) => {
        AccessibilityInfo.announceForAccessibility(sentence);
        return undefined;
    });
    const at = highlight ? title.indexOf(highlight) : -1;
    return (
        <Text
            accessibilityRole="header"
            accessibilityLabel={title}
            className="font-sans-bold text-foreground text-center text-[29px] tracking-[-0.7px]"
            maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
            style={{ lineHeight }}
        >
            {highlight && at >= 0 ? (
                <>
                    {title.slice(0, at)}
                    <Text className="font-sans-bold text-danger">{highlight}</Text>
                    {title.slice(at + highlight.length)}
                </>
            ) : (
                title
            )}
        </Text>
    );
}

interface ContentProps extends Actions {
    result: Opening;
    examples: readonly string[];
    onExample: (text: string) => void;
    zone: LedgerZone;
    mathOpen?: boolean;
    keyboard: boolean;
    /** What is left under Ori. */
    room: number;
    inset: number;
    /** What follows everything, scrolled with it, as wide as the screen. */
    foot?: ReactNode;
}

function Content({
    result,
    examples,
    onExample,
    zone,
    mathOpen = false,
    keyboard,
    room,
    inset,
    foot,
    ...actions
}: ContentProps) {
    const words = useWording(result, zone);
    const { t } = words;
    const [selected, select] = useState<string | null>(null);
    const [expanded, expand] = useState(mathOpen);
    const [tapped, setTapped] = useState(false);
    const [body, setBody] = useState(0);
    const [factHeight, setFactHeight] = useState(0);
    const [mathEnd, setMathEnd] = useState(0);
    const [titleHeight, setTitleHeight] = useState(0);
    const scroll = useRef<ScrollViewInstance>(null);
    const matters = result.kind === "matters" ? result.matters : [];
    const current = matters.find((item) => item.dismiss.key === selected) ?? matters[0];
    const rest = matters.filter((item) => item !== current);
    const sentence = current ? words.describe(current) : words.clear();
    const toggle = expanded ? t("today.lessMath") : t("today.math");
    const fact = words.lastWeek();
    // Where the total would open under the fold, the sentence gives it its room. Math already open waits below it.
    const reveal = tapped && expanded && mathEnd > room ? Math.max(titleHeight + inset, mathEnd - room) : 0;
    useMirror([reveal], ([y]) => {
        scroll.current?.scrollTo({ animated: true, y });
        return undefined;
    });
    return (
        <ScrollView
            key={current?.dismiss.key ?? "clear"}
            className="flex-1"
            contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
            ref={scroll}
        >
            <Animated.View
                entering={QUICK_IN}
                className="gap-2 pb-3"
                style={{ paddingTop: inset }}
                onLayout={({ nativeEvent }) => setBody(nativeEvent.layout.height)}
            >
                {keyboard && room < titleHeight + inset ? null : (
                    <Animated.View
                        layout={SLIDE}
                        onLayout={({ nativeEvent }) => setTitleHeight(nativeEvent.layout.height)}
                    >
                        <Headline {...sentence} />
                    </Animated.View>
                )}
                {keyboard ? null : (
                    <>
                        {current?.kind === "short" ? (
                            <>
                                <Animated.View layout={SLIDE}>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={[sentence.line, toggle].join(" ")}
                                        accessibilityState={{ expanded }}
                                        className="min-h-11 justify-center active:opacity-60"
                                        onPress={() => {
                                            setTapped(true);
                                            expand(!expanded);
                                        }}
                                    >
                                        {/* Android drops the underline when only the nested label changes. */}
                                        <Detail className="text-muted text-center" key={toggle}>
                                            {sentence.line} <Text className="font-sans-medium underline">{toggle}</Text>
                                        </Detail>
                                    </Pressable>
                                </Animated.View>
                                {expanded ? (
                                    <View
                                        onLayout={({ nativeEvent: { layout } }) => setMathEnd(layout.y + layout.height)}
                                    >
                                        <Breakdown matter={current} words={words} />
                                    </View>
                                ) : null}
                            </>
                        ) : null}
                        {current?.kind !== "short" && sentence.line ? (
                            <Animated.View layout={SLIDE}>
                                <Detail className="text-muted text-center">{sentence.line}</Detail>
                            </Animated.View>
                        ) : null}
                        {current ? <MatterActions {...actions} matter={current} words={words} /> : null}
                    </>
                )}
            </Animated.View>
            {keyboard ? null : (
                <>
                    <View className="grow" />
                    <Animated.View entering={QUICK_IN} layout={SLIDE}>
                        {rest.map((item) => (
                            <LowerMatter
                                item={item}
                                key={item.dismiss.key}
                                onPress={() => {
                                    select(item.dismiss.key);
                                    expand(false);
                                }}
                                words={words}
                            />
                        ))}
                        {fact ? (
                            <View
                                className="border-border border-t py-2"
                                onLayout={({ nativeEvent }) => setFactHeight(nativeEvent.layout.height)}
                            >
                                <Detail>{fact}</Detail>
                            </View>
                        ) : null}
                        {result.kind === "clear" ? (
                            <FittingExamples
                                examples={examples}
                                onPick={onExample}
                                room={body > 0 ? room - body - (fact ? factHeight : 0) - 28 : 0}
                            />
                        ) : null}
                    </Animated.View>
                    {foot ? <View className="-mx-6">{foot}</View> : null}
                </>
            )}
        </ScrollView>
    );
}

function LowerMatter({ item, onPress, words }: { item: TodayMatter; onPress: () => void; words: Wording }) {
    const colors = useColors();
    const { title, summary, detail, line, leading } = words.describe(item);
    const secondary = detail ?? (item.kind === "due" ? line : null);
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={[title, secondary].filter(Boolean).join(" ")}
            className="border-border min-h-[52px] flex-row items-center gap-2 border-t py-2 active:opacity-60"
            onPress={onPress}
        >
            <View className="flex-1 gap-1">
                <Detail>
                    {summary && leading ? <Text className="font-sans-bold">{`${leading} `}</Text> : null}
                    {summary ?? title}
                </Detail>
                {secondary ? (
                    <Text className="text-muted text-footnote" maxFontSizeMultiplier={LARGEST_DETAIL_FONT_SCALE}>
                        {secondary}
                    </Text>
                ) : null}
            </View>
            <HugeiconsIcon icon={ArrowRight01Icon} color={colors.subtle} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}

/** Beside the close button, where a short screen, large text or the keyboard still leave her room. */
const BESIDE_CLOSE = -48;
const ROOMY_HEIGHT = 480;

/** Ori keeps one place whatever there is to say, so only the words under her change. */
export function OriTodayView({
    result,
    noticeShown = false,
    underBar = false,
    ...content
}: Omit<ContentProps, "inset" | "keyboard" | "result" | "room"> &
    Pick<TodayProps, "noticeShown"> & {
        result: Opening | null;
        /** Under a native bar, which leaves no room beside its button. */
        underBar?: boolean;
    }) {
    const measure = useOriMeasure();
    const large = useAccessibilityTextSize();
    const [height, setHeight] = useState(0);
    const arriving = useArrivingKeyboardHeight();
    const settled = useKeyboardHeight();
    const keyboard = arriving > 0 || settled > 0;
    const roomy = height >= ROOMY_HEIGHT && !large && !keyboard && content.foot === undefined;
    const tight = underBar ? 0 : BESIDE_CLOSE;
    const top = roomy ? Math.round(height * 0.13) : tight;
    return (
        <View className="flex-1" onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}>
            {height === 0 ? null : (
                <Pressable
                    accessible={false}
                    // Only as wide as Ori: pulled up on short screens, a full row would cover the close button.
                    className="self-center"
                    onLayout={measure}
                    onPress={Keyboard.dismiss}
                    style={{ marginTop: top }}
                >
                    <OriSlot size={ORI_SIZE} />
                </Pressable>
            )}
            {result === null ? (
                <Pressable accessible={false} className="flex-1" onPress={Keyboard.dismiss} />
            ) : (
                <Content
                    {...content}
                    inset={noticeShown && !roomy ? UNDER_NOTICE : 8}
                    keyboard={keyboard}
                    result={result}
                    room={height - top - ORI_SIZE}
                />
            )}
        </View>
    );
}
