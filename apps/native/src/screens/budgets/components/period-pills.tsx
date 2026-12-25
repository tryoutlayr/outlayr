import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { Pressable } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { budgetPeriodName } from "@/domain/budget-math";
import { useTranslation } from "@/i18n/context";

const PERIODS = [BUDGET_TYPE.day, BUDGET_TYPE.week, BUDGET_TYPE.month, BUDGET_TYPE.year] as const;

export function PeriodPills({ onChange, type }: { onChange: (period: number) => void; type: number }) {
    const t = useTranslation();
    return (
        <>
            {PERIODS.map((period) => (
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: period === type }}
                    className={cn(
                        "h-[38px] items-center justify-center rounded-[19px] border px-3.5",
                        period === type ? "border-tint bg-tint/10" : "border-border"
                    )}
                    key={period}
                    onPress={() => onChange(period)}
                >
                    <Text className={cn("text-subtitle", period === type ? "text-tint" : "text-foreground")}>
                        {t(budgetPeriodName(period))}
                    </Text>
                </Pressable>
            ))}
        </>
    );
}
