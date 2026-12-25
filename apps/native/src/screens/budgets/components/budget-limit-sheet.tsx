import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import type { ExpenseContribution } from "@outlayr/money/budget-spent";
import type { Ref } from "react";

import { PresentedSheet, usePresentedSheet } from "@/components/presented-sheet";

import { BudgetLimitBody } from "./budget-limit-body";
import type { LimitCommit, LimitTarget } from "./budget-limit-body";

interface BudgetLimitSheetProps {
    calendar: { firstDayOfMonth: number; firstWeekday: number };
    contributions: readonly ExpenseContribution[];
    currency: string;
    nowMs: number;
    onCommit: (commit: LimitCommit) => void;
    ref?: Ref<BottomSheetModal>;
    target: LimitTarget | null;
}

export function BudgetLimitSheet({
    target,
    contributions,
    currency,
    nowMs,
    calendar,
    onCommit,
    ref,
}: BudgetLimitSheetProps) {
    const { presentation, sheet } = usePresentedSheet();

    return (
        <PresentedSheet {...sheet} paddingTop={14} ref={ref}>
            {target ? (
                <BudgetLimitBody
                    calendar={calendar}
                    contributions={contributions}
                    currency={currency}
                    // Limit is in the key because the editor behind can change it, and a foreign-currency
                    // limit moves with the anchor (valued at the window's opening-day rate).
                    key={`${target.categoryId ?? "everything"}:${target.type}:${target.limit}:${presentation}`}
                    nowMs={nowMs}
                    onCommit={onCommit}
                    target={target}
                />
            ) : null}
        </PresentedSheet>
    );
}
