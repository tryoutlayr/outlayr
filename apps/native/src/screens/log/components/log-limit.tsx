import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { use } from "react";
import { Pressable, View } from "react-native";

import { AmountsHiddenContext } from "@/components/amount-text";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import type { MainBudgetView } from "@/data/budgets";
import { budgetPace, leftPerDay, overPace } from "@/domain/budget-math";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

/** The overall budget under the Log total, only when it runs monthly. Amounts are in the ledger's currency. */
interface LogLimitProps {
    budget: MainBudgetView | null;
    currency: string;
    figureCurrency?: string;
    nowMs: number;
    onPress: () => void;
}

export function LogLimit({ budget, ...props }: LogLimitProps) {
    if (budget?.type !== BUDGET_TYPE.month) {
        return null;
    }
    return <MonthLimit budget={budget} {...props} />;
}

function MonthLimit({
    budget,
    currency,
    figureCurrency = currency,
    nowMs,
    onPress,
}: Omit<LogLimitProps, "budget"> & { budget: MainBudgetView }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const now = new Date(nowMs);
    const money = (amount: number, cents = showCents) =>
        hidden ? maskedAmount(currency) : formatAmount(amount, currency, cents, language);

    const over = budget.overBudget;
    const unconverted = !budget.exact && budget.limit === 0;
    const mark = budget.exact || hidden ? "" : ` ${currency}?`;
    const ahead = over || unconverted ? 0 : overPace(budget.spent, budget.amount, budget.window, now);
    let filled = 0;
    if (!unconverted) {
        filled = over ? 1 : Math.min(1, Math.max(0, budget.spent / (budget.amount || 1)));
    }
    const statusBase = over
        ? t("log.limit.over", { amount: money(-budget.leftover) })
        : t("log.limit.left", { amount: money(budget.leftover) });
    const status = unconverted ? null : `${statusBase}${mark}`;
    const perDay =
        over || unconverted
            ? null
            : t("budgets.perDay", { amount: money(leftPerDay(budget.leftover, budget.window, now), false) });
    const limitCode = unconverted ? (budget.currency ?? currency) : currency;
    const limitFigure = hidden
        ? maskedAmount(limitCode)
        : formatAmount(unconverted ? budget.storedLimit : budget.amount, limitCode, false, language);
    const limitBase = figureCurrency === limitCode ? limitFigure : `${limitFigure} ${limitCode}`;
    const limit = unconverted ? `${limitBase}${mark}` : limitBase;
    const accessibilityLabel =
        status === null ? limit : t("log.limit.a11y", { limit, status: perDay ? `${status} · ${perDay}` : status });

    return (
        <Pressable
            accessibilityLabel={accessibilityLabel}
            accessibilityRole="button"
            className="border-border gap-2 border-t py-3"
            onPress={onPress}
        >
            <View className="flex-row flex-wrap items-baseline justify-between gap-x-2">
                <Text className="text-muted text-footnote" numberOfLines={1}>
                    {t("log.limit.label", { limit })}
                </Text>
                {status === null ? null : (
                    <Text className="text-muted text-footnote tabular-nums" numberOfLines={1}>
                        <Text className={cn("font-sans-semibold", over ? "text-over-budget" : "text-foreground")}>
                            {status}
                        </Text>
                        {perDay ? ` · ${perDay}` : null}
                    </Text>
                )}
            </View>
            <View className="justify-center">
                <View className={cn("h-2 overflow-hidden rounded-full", over ? "bg-rail-over" : "bg-rail-track")}>
                    <View
                        className={cn("h-full rounded-full", over ? "bg-over-budget" : "bg-foreground")}
                        style={{ width: `${filled * 100}%` }}
                    />
                </View>
                {over ? null : (
                    <View
                        className="bg-foreground absolute h-3.5 w-0.5 rounded-full"
                        style={{ left: `${budgetPace(budget.window, now).elapsed * 100}%` }}
                    />
                )}
            </View>
            {ahead > 0 ? (
                <Text className="text-footnote text-over-budget tabular-nums">
                    {t("log.limit.overPace", { amount: money(ahead, false) })}
                </Text>
            ) : null}
        </Pressable>
    );
}
