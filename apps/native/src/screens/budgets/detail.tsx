import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { useRef } from "react";
import { View } from "react-native";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { ScreenHeader } from "@/components/screen-header";
import { useSetting } from "@/contexts/display-settings-context";
import { useCategoryBudget } from "@/data/budgets";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import type { Database } from "@/db/client";
import { editedLimit } from "@/domain/budget-math";
import { useLeaveWhenGone } from "@/hooks/use-leave-when-gone";
import { ScreenChrome } from "@/navigation/list-detail";
import { BudgetDetailContent, useBudgetDetailEditor } from "@/screens/budgets/components/budget-detail-content";
import { BudgetDetailToolbar } from "@/screens/budgets/components/budget-detail-toolbar";
import { patchBudgetCommand } from "@/state/planning-commands";

export function BudgetDetail({ db, id, onDone }: { db: Database; id: string; onDone: () => void }) {
    const editor = useBudgetDetailEditor(db, patchBudgetCommand, "Failed to change the budget");
    const { inDetailPane, nowMs, periodOffset } = editor;
    const { budget, transactions, periodsBack, contributions } = useCategoryBudget(db, id, nowMs, periodOffset);
    const { requestDelete } = useDeferredDelete("budget");
    const limitSheetRef = useRef<BottomSheetModal>(null);
    const firstDayOfMonth = useSetting("firstDayOfMonth");
    const firstWeekday = useSetting("firstWeekday");
    const calendar = { firstDayOfMonth, firstWeekday };

    useLeaveWhenGone(!inDetailPane && budget === null, onDone);

    if (!budget) {
        return <View className="bg-background flex-1" />;
    }

    const deleteBudget = () => {
        requestDelete(budget.id);
        onDone();
    };

    return (
        <>
            <BudgetDetailContent
                budget={budget}
                calendar={calendar}
                contributions={contributions}
                db={db}
                editor={editor}
                limitSheetRef={limitSheetRef}
                periodsBack={periodsBack}
                target={{
                    categoryId: budget.categoryId,
                    color: budget.color,
                    emoji: budget.emoji,
                    icon: budget.icon,
                    ...editedLimit(budget),
                    name: budget.name,
                    type: budget.type,
                    window: budget.window,
                }}
                tile={
                    inDetailPane ? (
                        <CategoryIconTile color={budget.color} emoji={budget.emoji} icon={budget.icon} size={34} />
                    ) : undefined
                }
                transactions={transactions}
            />

            <ScreenChrome>
                <ScreenHeader title={budget.name} />
                <BudgetDetailToolbar onDelete={deleteBudget} />
            </ScreenChrome>
        </>
    );
}
