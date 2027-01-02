import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { useState } from "react";
import type { ReactNode, RefObject } from "react";

import { Text } from "@/components/text";
import { useGlobalCurrency } from "@/data/app-meta";
import { burndownOf } from "@/data/budgets";
import type { CategoryBudgetDetail, CategoryBudgetView, MainBudgetView } from "@/data/budgets";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { budgetDetailPace, budgetPeriodPhrase, budgetWindowLabel, unpricedLimit } from "@/domain/budget-math";
import { budgetNextStep } from "@/domain/budget-next-step";
import { useTranslation } from "@/i18n/context";
import { notifyFailure } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { useInDetailPane } from "@/navigation/list-detail";
import { BudgetDetailView } from "@/screens/budgets/components/budget-detail-view";
import { BudgetEditor } from "@/screens/budgets/components/budget-editor";
import type { LimitCommit, LimitTarget } from "@/screens/budgets/components/budget-limit-body";
import { BudgetLimitSheet } from "@/screens/budgets/components/budget-limit-sheet";
import { BudgetPeriodStepper } from "@/screens/budgets/components/budget-period-stepper";
import { useCommitLatch } from "@/screens/budgets/components/use-commit-latch";
import { SILENT } from "@/state/atom-command";
import type { patchBudgetCommand } from "@/state/planning-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function useBudgetDetailEditor(db: Database, command: typeof patchBudgetCommand, failure: string) {
    const router = useRouter();
    const t = useTranslation();
    const inDetailPane = useInDetailPane();
    const haptics = useHaptics();
    const currency = useGlobalCurrency(db);
    const latch = useCommitLatch();
    const reportFailure = (cause: Cause.Cause<unknown>) => {
        console.error(failure, Cause.squash(cause));
        notifyFailure({ body: t("budgets.save.failedBody"), title: t("budgets.save.failedTitle") });
    };
    const write = useAtomAction(command, { onFailure: reportFailure }, SILENT);
    const commitLimitWrite = useAtomAction(
        command,
        { onFailure: reportFailure, onSettled: latch.release, onSuccess: () => haptics("success") },
        SILENT
    );
    const nowMs = useNow();
    const [periodOffset, setPeriodOffset] = useState(0);
    return { commitLimitWrite, currency, inDetailPane, latch, nowMs, periodOffset, router, setPeriodOffset, t, write };
}

interface BudgetDetailContentProps extends Omit<CategoryBudgetDetail, "budget"> {
    budget: CategoryBudgetView | MainBudgetView;
    calendar: { firstDayOfMonth: number; firstWeekday: number };
    db: Database;
    editor: ReturnType<typeof useBudgetDetailEditor>;
    limitSheetRef: RefObject<BottomSheetModal | null>;
    target: LimitTarget;
    tile: ReactNode;
}

export function BudgetDetailContent({
    budget,
    calendar,
    contributions,
    db,
    editor,
    limitSheetRef,
    periodsBack,
    target,
    tile,
    transactions,
}: BudgetDetailContentProps) {
    const { commitLimitWrite, currency, inDetailPane, latch, nowMs, periodOffset, router, setPeriodOffset, t, write } =
        editor;
    const own = unpricedLimit(budget);
    const burndown = burndownOf(
        contributions,
        nowMs,
        budget.type === BUDGET_TYPE.day || own ? null : budget,
        target.categoryId ?? null
    );
    const commitLimit = ({ limit, limitChanged, type }: LimitCommit) => {
        if (!latch.hold()) {
            return;
        }
        limitSheetRef.current?.dismiss();
        commitLimitWrite({
            db,
            id: budget.id,
            patch: { ...(limitChanged && { amount: limit, amountCurrency: target.currency }), type },
        });
    };

    const { closed, perDay } = budgetDetailPace(budget, new Date(nowMs), periodOffset);

    return (
        <>
            <BudgetDetailView
                amount={budget.amount}
                burndown={burndown}
                closed={closed}
                currency={currency}
                editor={
                    closed ? (
                        <Text className="text-muted text-subtitle pt-6 leading-snug">
                            {t("budgets.editor.closedWindow")}
                        </Text>
                    ) : (
                        <BudgetEditor
                            amount={budget.amount}
                            calendar={calendar}
                            carry={budget.carry}
                            currency={own?.currency ?? currency}
                            foreignCurrency={own || budget.currency === currency ? null : budget.currency}
                            limit={own?.amount ?? budget.limit}
                            name={budget.customName}
                            namePlaceholder={budget.name}
                            nowMs={nowMs}
                            onChange={(edit) => write({ db, id: budget.id, patch: edit })}
                            onChangeLimit={() => limitSheetRef.current?.present()}
                            rollover={budget.rollover}
                            startDate={budget.anchor}
                            type={budget.type}
                        />
                    )
                }
                leftover={budget.leftover}
                leftPerDayAmount={own ? null : perDay}
                own={own}
                onPressTransaction={(row) => {
                    if (row.installment) {
                        router.push({
                            params: { planId: row.installment.planId },
                            pathname: "/installments/[planId]",
                        });
                        return;
                    }
                    router.push(`/transactions/${row.id}`);
                }}
                overBudget={budget.overBudget}
                period={closed ? budgetWindowLabel(budget.window, budget.type) : t(budgetPeriodPhrase(budget.type))}
                spent={budget.spent}
                step={budgetNextStep(budget, burndown, { closed, perDay })}
                stepper={
                    periodsBack > 0 ? (
                        <BudgetPeriodStepper
                            maxBack={periodsBack}
                            offset={periodOffset}
                            onStep={setPeriodOffset}
                            type={budget.type}
                            window={budget.window}
                        />
                    ) : null
                }
                tile={tile}
                title={inDetailPane ? budget.name : undefined}
                transactions={transactions}
                type={budget.type}
                window={budget.window}
            />

            <BudgetLimitSheet
                calendar={calendar}
                contributions={contributions}
                currency={currency}
                nowMs={nowMs}
                onCommit={commitLimit}
                ref={limitSheetRef}
                target={target}
            />
        </>
    );
}
