import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { setRunwayGoals } from "@/data/runway";
import type { GoalReserve, RunwayMonth } from "@/data/runway";
import type { Database } from "@/db/client";
import { formatSentenceDate, dayOfMonth, monthAbbrevTitle } from "@/domain/dates";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { useAtomAction } from "@/state/use-atom-action";

import { listText } from "../labels";
import { RunwaySwitch } from "./runway-switch";

interface GoalsSectionProps {
    currency: string;
    db: Database;
    goals: readonly GoalReserve[];
    goalsOn: boolean;
    hidden: boolean;
    language: Language;
    month: RunwayMonth;
    paydays: readonly Date[];
    mutedColor: string;
    showCents: boolean;
    textColor: string;
    zone: LedgerZone;
}

function GoalRows({
    currency,
    goals,
    hidden,
    language,
    showCents,
    textColor,
    mutedColor,
    zone,
}: {
    currency: string;
    goals: readonly GoalReserve[];
    hidden: boolean;
    language: Language;
    mutedColor: string;
    showCents: boolean;
    textColor: string;
    zone: LedgerZone;
}) {
    const t = useTranslation();
    const money = (amount: number) =>
        hidden ? maskedAmount(currency) : formatAmount(amount, currency, showCents, language);
    return (
        <>
            {goals.map((goal) => (
                <View className="gap-0.5 pt-3" key={goal.goalId}>
                    <View className="flex-row items-baseline justify-between gap-3">
                        <Text className={cn("font-sans-medium text-body flex-1", textColor)}>{goal.name}</Text>
                        <Text className={cn("text-body tabular-nums", textColor)}>{money(goal.perPayday)}</Text>
                    </View>
                    <Text className={cn("text-footnote", mutedColor)}>
                        {t("runway.goals.progress", {
                            date: formatSentenceDate(goal.targetDate, language, zone),
                            saved: money(goal.saved),
                            target: money(goal.target),
                        })}
                    </Text>
                </View>
            ))}
        </>
    );
}

export function GoalsSection({
    currency,
    db,
    goals,
    goalsOn,
    hidden,
    language,
    month,
    paydays,
    mutedColor,
    showCents,
    textColor,
    zone,
}: GoalsSectionProps) {
    const t = useTranslation();
    const setGoals = useAtomAction(setRunwayGoals);
    if (goals.length === 0) {
        return null;
    }
    const money = (amount: number) =>
        hidden ? maskedAmount(currency) : formatAmount(amount, currency, showCents, language);
    const totalPerPayday = goals.reduce((sum, goal) => sum + goal.perPayday, 0);
    const previewLabel = t("runway.goals.preview", { amount: money(totalPerPayday) });
    const paydayDays = paydays
        .filter((day) => day.getTime() >= month.start.getTime() && day.getTime() < month.end.getTime())
        .map((day) => dayOfMonth(day, language, zone));
    const paydayText =
        paydayDays.length === 0
            ? t("runway.goals.noPaydays")
            : `${monthAbbrevTitle(month.start, language, zone)} ${listText(paydayDays, t)}`;
    return (
        <View className="gap-1 pt-3 pb-1">
            <View className="flex-row items-center justify-between gap-3">
                <Text className={cn("font-sans-medium text-body flex-1", textColor)}>{previewLabel}</Text>
                <RunwaySwitch
                    accessibilityLabel={previewLabel}
                    onValueChange={(enabled) => setGoals({ db, enabled })}
                    testID="runway-goals"
                    value={goalsOn}
                />
            </View>
            <Text
                className={cn("text-subtitle", mutedColor)}
            >{`${paydayText} · ${t("runway.goals.noMoneyMoves")}`}</Text>
            <GoalRows
                currency={currency}
                goals={goals}
                hidden={hidden}
                language={language}
                mutedColor={mutedColor}
                showCents={showCents}
                textColor={textColor}
                zone={zone}
            />
        </View>
    );
}
