import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { VoiceQuestion } from "@outlayr/backend/confect/lib/voiceQuestion";
import type { Href } from "expo-router";
import { use } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { AmountsHiddenContext, HeroNumber } from "@/components/amount-text";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useInsightsCalendar } from "@/data/use-insights";
import { useBalanceAnswer, useBudgetAnswer, useMeasureAnswer, useUpcomingAnswer } from "@/data/use-ori-answer";
import type { OriBalance, OriBudget } from "@/data/use-ori-answer";
import { formatDueDay, formatSentenceDate } from "@/domain/dates";
import { coversNow, resolveOriWindow } from "@/domain/ori-answer";
import type { OriMeasureRow, OriMeasureSubject, OriUnknownName } from "@/domain/ori-answer";
import {
    LARGEST_TITLE_FONT_SCALE,
    useAccessibilityTextSize,
    useTitleLineHeight,
} from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { useOriMoney } from "./use-ori-money";

const HERO_SIZE = 58;
const BAR_HEIGHT = 5;

interface AnswerProps {
    nowMs: number;
    onOpen: (href: Href) => void;
    question: VoiceQuestion;
}

interface Figure {
    amount: number;
    code: string;
    /** The `USD?` mark a total that leaves money out carries. */
    mark?: string;
    /** Opens the screen this figure lives on. */
    onPress?: () => void;
    toneClass?: string;
}

function Chevron() {
    const colors = useColors();
    return <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />;
}

function Hero({ amount, code, mark, onPress, toneClass }: Figure) {
    const hidden = use(AmountsHiddenContext);
    const { shown, spoken } = useOriMoney();
    const number = hidden ? (
        <Text className="text-muted font-sans" style={{ fontSize: HERO_SIZE }}>
            {shown(amount, code)}
        </Text>
    ) : (
        <HeroNumber amount={amount} code={code} sign={amount < 0 ? "-" : ""} size={HERO_SIZE} toneClass={toneClass} />
    );
    const figure = (
        <View className="flex-row items-baseline gap-2">
            {number}
            {mark === undefined ? null : <Text className="text-subtle text-label font-sans-semibold">{mark}</Text>}
        </View>
    );
    const label = mark === undefined ? spoken(amount, code) : `${spoken(amount, code)} ${mark}`;
    if (onPress === undefined) {
        return (
            <View accessibilityLabel={label} accessible>
                {figure}
            </View>
        );
    }
    return (
        <Pressable
            accessibilityLabel={label}
            accessibilityRole="button"
            className="flex-row items-center justify-between active:opacity-60"
            onPress={onPress}
        >
            {figure}
            <Chevron />
        </Pressable>
    );
}

/** A question's title, its one big figure and what backs it up. */
function Answer({
    children,
    figure,
    footnote,
    note,
    title,
}: {
    children?: ReactNode;
    figure?: Figure;
    footnote?: string;
    note?: string;
    title: string;
}) {
    const { spoken } = useOriMoney();
    const spokenFigure = figure ? [spoken(figure.amount, figure.code), figure.mark].filter(Boolean).join(" ") : null;
    const announcement = [title, spokenFigure, note, footnote].filter(Boolean).join(", ");
    useMirror([announcement], ([next]) => {
        AccessibilityInfo.announceForAccessibility(next);
        return undefined;
    });
    const lineHeight = useTitleLineHeight(27);
    return (
        <View className="gap-4">
            <Text
                accessibilityRole="header"
                className="font-sans-bold text-foreground text-[22px] tracking-[-0.4px]"
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                style={{ lineHeight }}
            >
                {title}
            </Text>
            {figure === undefined && note === undefined ? null : (
                <View className="gap-1">
                    {figure === undefined ? null : <Hero {...figure} />}
                    {note === undefined ? null : (
                        <Text className={cn(figure ? "text-footnote text-muted" : "text-body text-foreground")}>
                            {note}
                        </Text>
                    )}
                </View>
            )}
            {children}
            {footnote === undefined ? null : <Text className="text-footnote text-muted">{footnote}</Text>}
        </View>
    );
}

interface RowView {
    amount: number;
    amountClass?: string;
    code: string;
    detail?: string;
    href?: Href;
    key: string;
    name: string;
}

function Row({ onOpen, row }: { onOpen: (href: Href) => void; row: RowView }) {
    const stacked = useAccessibilityTextSize();
    const { shown, spoken } = useOriMoney();
    const { amount, amountClass, code, detail, href, name } = row;
    return (
        <Pressable
            accessibilityLabel={[name, detail, spoken(amount, code)].filter(Boolean).join(", ")}
            accessibilityRole={href ? "button" : "text"}
            className={cn(
                "min-h-[52px] py-3",
                href && "active:opacity-60",
                stacked ? "gap-1" : "flex-row items-center gap-3"
            )}
            disabled={!href}
            onPress={() => {
                if (href) {
                    onOpen(href);
                }
            }}
        >
            <View className={cn(stacked ? "self-stretch" : "min-w-0 flex-1")}>
                <Text className="text-body text-foreground font-sans-medium" numberOfLines={2}>
                    {name}
                </Text>
                {detail ? <Text className="text-footnote text-muted">{detail}</Text> : null}
            </View>
            <View className={cn("flex-row items-center gap-1.5", stacked && "self-end")}>
                <Text className={cn("font-sans-semibold text-body text-foreground tabular-nums", amountClass)}>
                    {shown(amount, code)}
                </Text>
                {href ? <Chevron /> : null}
            </View>
        </Pressable>
    );
}

function Rows({ onOpen, rows }: { onOpen: (href: Href) => void; rows: readonly RowView[] }) {
    return rows.length === 0 ? null : (
        <View>
            {rows.map((row, index) => (
                <View className={cn(index > 0 && "border-border border-t")} key={row.key}>
                    <Row onOpen={onOpen} row={row} />
                </View>
            ))}
        </View>
    );
}

function Bar({ color, share, toneClass }: { color?: string; share: number; toneClass?: string }) {
    return (
        <View className="bg-border w-full overflow-hidden rounded-full" style={{ height: BAR_HEIGHT }}>
            <View
                className={cn("rounded-full", toneClass)}
                style={{
                    // An undefined color would still win over the class.
                    ...(color === undefined ? null : { backgroundColor: color }),
                    height: BAR_HEIGHT,
                    width: `${Math.min(1, Math.max(0, share)) * 100}%`,
                }}
            />
        </View>
    );
}

function CategoryShares({
    code,
    rows,
}: {
    code: string;
    rows: readonly Extract<OriMeasureRow, { kind: "category" | "other" }>[];
}) {
    const t = useTranslation();
    const colors = useColors();
    const { shown, spoken } = useOriMoney();
    const largest = Math.max(...rows.map(({ amount }) => amount));
    return (
        <View className="gap-3">
            {rows.map((row) => {
                const name =
                    row.kind === "other" ? t("voice.answer.other") : row.name || t("voice.answer.uncategorized");
                return (
                    <View
                        accessibilityLabel={`${name}, ${spoken(row.amount, code)}`}
                        accessible
                        className="gap-1.5"
                        key={row.kind === "other" ? "other" : row.id}
                    >
                        <View className="flex-row items-center justify-between gap-3">
                            <Text className="text-body text-foreground min-w-0 flex-1" numberOfLines={1}>
                                {name}
                            </Text>
                            <Text className="font-sans-semibold text-body text-foreground tabular-nums">
                                {shown(row.amount, code)}
                            </Text>
                        </View>
                        <Bar
                            color={row.kind === "other" ? colors.subtle : row.color}
                            share={largest > 0 ? row.amount / largest : 0}
                        />
                    </View>
                );
            })}
        </View>
    );
}

function unknownText(unknown: OriUnknownName, t: TranslateFn): string {
    return unknown.kind === "account"
        ? t("voice.answer.unknownAccountBody", { name: unknown.name })
        : t("voice.answer.unknownCategory", { name: unknown.name });
}

const MEASURE_TITLES = {
    income: "voice.answer.title.income",
    net: "voice.answer.title.net",
    spent: "voice.answer.title.spent",
} as const;

function MeasureAnswer({ nowMs, onOpen, question, subject }: AnswerProps & { subject: OriMeasureSubject }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { shown } = useOriMoney();
    const hidden = use(AmountsHiddenContext);
    const db = useDatabase();
    const { zone } = useInsightsCalendar(db);
    const answer = useMeasureAnswer(db, question, subject, nowMs);
    const { currency, previous, total } = answer;
    const title = [t(MEASURE_TITLES[subject]), answer.periodLabel, answer.scopeName].filter(Boolean).join(" · ");
    if (answer.unknown !== null) {
        return <Answer note={unknownText(answer.unknown, t)} title={title} />;
    }
    const shares = answer.rows.filter((row) => row.kind === "category" || row.kind === "other");
    const rows = answer.rows.flatMap((row): RowView[] => {
        if (row.kind === "entry") {
            const date = formatSentenceDate(row.date, language, zone);
            const { installment } = row;
            return [
                {
                    amount: row.amount,
                    code: row.currency ?? currency,
                    detail: installment
                        ? `${date} · ${t("installments.cuota", { count: installment.of, index: installment.sequence })}`
                        : date,
                    href: installment
                        ? { params: { planId: installment.planId }, pathname: "/installments/[planId]" }
                        : { params: { id: row.id }, pathname: "/transactions/[id]" },
                    key: row.key,
                    name: row.name || t("voice.answer.uncategorized"),
                },
            ];
        }
        if (row.kind === "flow") {
            const income = row.direction === "in";
            return [
                {
                    amount: row.amount,
                    amountClass: income ? "text-income" : undefined,
                    code: currency,
                    key: row.direction,
                    name: income ? t("voice.answer.in") : t("voice.answer.out"),
                },
            ];
        }
        return [];
    });
    return (
        <Answer
            figure={{
                amount: total,
                code: currency,
                mark: answer.exact || hidden ? undefined : `${currency}?`,
                toneClass: subject === "income" ? "text-income" : undefined,
            }}
            footnote={
                answer.entries === 0 ? t("voice.answer.empty") : t("voice.answer.basedOn", { count: answer.entries })
            }
            note={
                previous === null
                    ? undefined
                    : t("voice.answer.previous", { amount: shown(previous.total, currency), label: previous.label })
            }
            title={title}
        >
            {shares.length === 0 ? null : <CategoryShares code={currency} rows={shares} />}
            <Rows onOpen={onOpen} rows={rows} />
        </Answer>
    );
}

function UpcomingAnswer({ nowMs, onOpen, question }: AnswerProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const db = useDatabase();
    const { zone } = useInsightsCalendar(db);
    const answer = useUpcomingAnswer(db, question, nowMs);
    const { shown } = useOriMoney();
    const { periodLabel } = answer;
    const title = [
        periodLabel === null
            ? t(answer.next ? "voice.answer.title.next" : "voice.answer.title.upcoming")
            : t("voice.answer.title.upcomingPeriod", { period: periodLabel }),
        answer.scopeName,
    ]
        .filter(Boolean)
        .join(" · ");
    if (answer.unknown !== null) {
        return <Answer note={unknownText(answer.unknown, t)} title={title} />;
    }
    const [total, ...others] = answer.totals;
    if (total === undefined) {
        return <Answer note={t("voice.answer.upcoming.empty")} title={title} />;
    }
    return (
        <Answer
            figure={{ amount: total.amount, code: total.currency }}
            footnote={t("voice.answer.upcoming.count", { count: answer.count })}
            note={
                others.length === 0
                    ? undefined
                    : others.map(({ amount, currency }) => `+ ${shown(amount, currency)}`).join(" ")
            }
            title={title}
        >
            <Rows
                onOpen={onOpen}
                rows={answer.rows.map((row) => ({
                    amount: row.amount,
                    code: row.currency,
                    detail: formatDueDay(row.date, new Date(nowMs), language, zone),
                    href: "/settings/upcoming",
                    key: row.key,
                    name: row.name || t("voice.answer.uncategorized"),
                }))}
            />
        </Answer>
    );
}

/** Said when another date was asked about, so today's figure never passes for it. */
function useTodayOnly(question: VoiceQuestion, nowMs: number): string | undefined {
    const t = useTranslation();
    const { language } = useLanguage();
    const calendar = useInsightsCalendar(useDatabase());
    return coversNow(question, new Date(nowMs), calendar, language) ? undefined : t("voice.answer.todayOnly");
}

const accountRows = (accounts: readonly OriBalance[]): RowView[] =>
    accounts.map(({ currency, id, name, total }) => ({
        amount: total,
        code: currency,
        href: { params: { accountId: id }, pathname: "/accounts/[accountId]" },
        key: id,
        name,
    }));

function BalanceAnswer({ nowMs, onOpen, question }: AnswerProps) {
    const t = useTranslation();
    const answer = useBalanceAnswer(useDatabase(), question.accountName, nowMs);
    const footnote = useTodayOnly(question, nowMs);
    if (answer.kind === "unknown") {
        return (
            <Answer
                note={t("voice.answer.unknownAccountBody", { name: answer.name })}
                title={t("voice.answer.title.unknownAccount")}
            />
        );
    }
    if (answer.kind === "sharedName") {
        return (
            <Answer footnote={footnote} title={t("voice.answer.title.account", { name: answer.name })}>
                <Rows onOpen={onOpen} rows={accountRows(answer.accounts)} />
            </Answer>
        );
    }
    if (answer.kind === "account") {
        const { currency, id, name, total } = answer.account;
        return (
            <Answer
                figure={{
                    amount: total,
                    code: currency,
                    onPress: () => onOpen({ params: { accountId: id }, pathname: "/accounts/[accountId]" }),
                }}
                footnote={footnote}
                title={t("voice.answer.title.account", { name })}
            />
        );
    }
    if (answer.accounts.length === 0) {
        return <Answer note={t("voice.answer.balance.empty")} title={t("voice.answer.title.balance")} />;
    }
    return (
        <Answer
            figure={{ amount: answer.total, code: answer.currency }}
            footnote={footnote}
            title={t("voice.answer.title.balance")}
        >
            <Rows onOpen={onOpen} rows={accountRows(answer.accounts)} />
        </Answer>
    );
}

function budgetHref({ id, main }: OriBudget): Href {
    return main ? "/balances/overall" : { params: { id }, pathname: "/balances/[id]" };
}

function BudgetAnswer({ nowMs, onOpen, question }: AnswerProps) {
    const t = useTranslation();
    const { shown } = useOriMoney();
    const { budgets, currency, scopeName } = useBudgetAnswer(useDatabase(), question, nowMs);
    const footnote = useTodayOnly(question, nowMs);
    const [only] = budgets;
    if (only === undefined) {
        return (
            <Answer
                note={
                    scopeName === null
                        ? t("voice.answer.noBudget.body")
                        : t("voice.answer.noBudget.category", { name: scopeName })
                }
                title={t("voice.answer.title.noBudget")}
            />
        );
    }
    const detailOf = ({ amount, over, own, perDay, spent }: OriBudget) =>
        own
            ? t("voice.answer.budget.spent", { limit: shown(own.amount, own.currency), spent: shown(spent, currency) })
            : [
                  over ? t("voice.answer.budget.over") : t("voice.answer.budget.left"),
                  t("voice.answer.budget.spent", { limit: shown(amount, currency), spent: shown(spent, currency) }),
                  over ? null : t("budgets.perDay", { amount: shown(perDay, currency) }),
              ]
                  .filter(Boolean)
                  .join(" · ");
    if (budgets.length > 1) {
        return (
            <Answer footnote={footnote} title={t("voice.answer.title.budgets")}>
                <Rows
                    onOpen={onOpen}
                    rows={budgets.map((budget) => ({
                        amount: budget.own?.amount ?? Math.abs(budget.left),
                        amountClass: budget.over ? "text-over-budget" : undefined,
                        code: budget.own?.currency ?? currency,
                        detail: detailOf(budget),
                        href: budgetHref(budget),
                        key: budget.id,
                        name: budget.name ?? "",
                    }))}
                />
            </Answer>
        );
    }
    const title =
        only.name === null ? t("voice.answer.title.budgetAll") : t("voice.answer.title.budget", { name: only.name });
    return (
        <Answer
            figure={{
                amount: only.own?.amount ?? Math.abs(only.left),
                code: only.own?.currency ?? currency,
                onPress: () => onOpen(budgetHref(only)),
                toneClass: only.over ? "text-over-budget" : undefined,
            }}
            footnote={footnote}
            note={detailOf(only)}
            title={title}
        >
            {only.own ? null : (
                <Bar
                    share={only.amount > 0 ? only.spent / only.amount : 1}
                    toneClass={only.over ? "bg-over-budget" : "bg-foreground"}
                />
            )}
        </Answer>
    );
}

function AnswerFor(props: AnswerProps) {
    const { nowMs, question } = props;
    const { language } = useLanguage();
    const calendar = useInsightsCalendar(useDatabase());
    const { subject } = question;
    switch (subject) {
        case "balance": {
            return <BalanceAnswer {...props} />;
        }
        case "budget": {
            return <BudgetAnswer {...props} />;
        }
        case "upcoming": {
            return <UpcomingAnswer {...props} />;
        }
        default: {
            const { start } = resolveOriWindow(question.period, new Date(nowMs), calendar, language);
            // Nothing has been spent in a month that hasn't started; what is due in it is the answer.
            return subject === "spent" && start.getTime() > nowMs ? (
                <UpcomingAnswer {...props} />
            ) : (
                <MeasureAnswer {...props} subject={subject} />
            );
        }
    }
}

/** Its own screen, so it reads the Log's hidden-amounts switch itself. */
export function OriAnswer(props: AnswerProps) {
    return (
        <AmountsHiddenContext value={useSetting("hideAmounts")}>
            <AnswerFor {...props} />
        </AmountsHiddenContext>
    );
}
