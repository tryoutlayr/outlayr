import type { BudgetWindow } from "@outlayr/money/budget-window";
import { use } from "react";

import { AmountsHiddenContext } from "@/components/amount-text";
import { OriStep } from "@/components/ori-step";
import { budgetPeriodPhrase } from "@/domain/budget-math";
import { isCalendarMonth } from "@/domain/budget-next-step";
import type { BudgetNextStep } from "@/domain/budget-next-step";
import { formatLongDay, monthLongTitle } from "@/domain/dates";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

interface BudgetNextStepRowProps {
    concealed: boolean;
    currency: string;
    onPressDay: () => void;
    /** As the strip above writes it, so the sentence repeats the same figure. */
    perDayFigure: string | null;
    step: BudgetNextStep;
    type: number;
    window: BudgetWindow;
}

const CLASS = "px-1 pt-5 pb-2";

export function BudgetNextStepRow({
    concealed,
    currency,
    onPressDay,
    perDayFigure,
    step,
    type,
    window,
}: BudgetNextStepRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const hidden = use(AmountsHiddenContext);
    const named = isCalendarMonth(window, type);
    const { zone } = window;
    const mask = maskedAmount(currency);

    switch (step.kind) {
        case "over": {
            const day = formatLongDay(step.day, language, zone);
            return (
                <OriStep
                    className={CLASS}
                    concealed={concealed}
                    link={{ onPress: onPressDay, words: day }}
                    pose="point"
                    sentence={t("budgets.step.over", { date: day })}
                />
            );
        }
        case "tight": {
            const params = {
                amount: hidden || perDayFigure === null ? mask : perDayFigure,
                date: formatLongDay(step.runOut, language, zone),
            };
            return (
                <OriStep
                    className={CLASS}
                    concealed={concealed}
                    pose="idea"
                    sentence={
                        named
                            ? t("budgets.step.tightMonth", {
                                  ...params,
                                  month: monthLongTitle(window.end, language, zone),
                              })
                            : t("budgets.step.tightDate", {
                                  ...params,
                                  end: formatLongDay(window.end, language, zone),
                              })
                    }
                />
            );
        }
        default: {
            const amount = hidden ? mask : formatAmount(step.left, currency, false, language);
            return (
                <OriStep
                    className={CLASS}
                    concealed={concealed}
                    pose="happy"
                    sentence={
                        named
                            ? t("budgets.step.paceMonth", {
                                  amount,
                                  month: monthLongTitle(window.start, language, zone),
                              })
                            : t("budgets.step.pacePeriod", { amount, period: t(budgetPeriodPhrase(type)) })
                    }
                />
            );
        }
    }
}
