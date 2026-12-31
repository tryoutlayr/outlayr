import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { windowEndMs } from "@outlayr/money/budget-window";
import { Color, Stack } from "expo-router";
import { useRef } from "react";
import { View } from "react-native";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { ScreenHeader } from "@/components/screen-header";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useSetting } from "@/contexts/display-settings-context";
import { useBudgetContributions, useExpenseContributions, useMainBudget } from "@/data/budgets";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import type { Database } from "@/db/client";
import { editedLimit } from "@/domain/budget-math";
import { useLeaveWhenGone } from "@/hooks/use-leave-when-gone";
import { ScreenChrome } from "@/navigation/list-detail";
import { BudgetDetailContent, useBudgetDetailEditor } from "@/screens/budgets/components/budget-detail-content";
import { patchMainBudgetCommand } from "@/state/planning-commands";
import { useColors } from "@/theme/use-colors";

export function OverallBudgetDetail({ db, onDone }: { db: Database; onDone: () => void }) {
    // Patched by field: `createMainBudget` overwrites every column it is passed.
    const editor = useBudgetDetailEditor(db, patchMainBudgetCommand, "Failed to change the overall budget");
    const { inDetailPane, nowMs, periodOffset, t } = editor;
    const colors = useColors();
    const { requestDelete } = useDeferredDelete("budget");
    const limitSheetRef = useRef<BottomSheetModal>(null);
    const firstDayOfMonth = useSetting("firstDayOfMonth");
    const firstWeekday = useSetting("firstWeekday");
    const calendar = { firstDayOfMonth, firstWeekday };
    const contributions = useExpenseContributions(db, nowMs);
    const budget = useMainBudget(db, nowMs, contributions, periodOffset);
    const transactions = useBudgetContributions(
        db,
        null,
        budget?.window.start ?? null,
        budget ? windowEndMs(budget.window, nowMs) : nowMs
    );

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
                periodsBack={budget.periodsBack}
                target={{
                    categoryId: null,
                    ...editedLimit(budget),
                    // Mid-sentence, so the fallback label is lowercased.
                    name: budget.customName ?? t("budgets.scope.everything").toLocaleLowerCase(),
                    type: budget.type,
                    window: budget.window,
                }}
                tile={
                    inDetailPane ? <CategoryIconTile color={colors.foreground} icon="Wallet01" size={34} /> : undefined
                }
                transactions={transactions}
            />

            <ScreenChrome>
                <ScreenHeader title={budget.name} />
                <Stack.Toolbar placement="right">
                    <Stack.Toolbar.Button
                        accessibilityLabel={t("budgets.action.delete")}
                        onPress={deleteBudget}
                        // `Color.ios` answers null off iOS.
                        tintColor={Color.ios.systemRed ?? colors.danger}
                    >
                        <Stack.Toolbar.Icon {...toolbarIcon("delete")} />
                    </Stack.Toolbar.Button>
                </Stack.Toolbar>
            </ScreenChrome>
        </>
    );
}
