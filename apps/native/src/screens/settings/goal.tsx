import * as Cause from "effect/Cause";
import { useNavigation, useRoute } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useRef } from "react";
import { Platform, View } from "react-native";

import { ContentSheet } from "@/components/content-sheet";
import { ChoiceRow } from "@/components/list/list-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import type { MoneyGoal } from "@/domain/money-goal";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { SILENT } from "@/state/atom-command";
import { setMoneyGoalCommand } from "@/state/onboarding-commands";
import { useAtomAction } from "@/state/use-atom-action";

const GOALS = ["spendLess", "save", "payDebt", "track"] as const satisfies readonly MoneyGoal[];

export function GoalSheet() {
    const db = useDatabase();
    const navigation = useNavigation();
    const route = useRoute();
    const t = useTranslation();
    const haptics = useHaptics();
    const chosen = useMeta(db, "moneyGoal");
    const saving = useRef(false);
    const setMoneyGoal = useAtomAction(
        setMoneyGoalCommand,
        {
            onFailure: (cause) => {
                console.error("Saving the money goal failed", Cause.squash(cause));
                haptics("error");
                saving.current = false;
            },
            onSuccess: () => {
                // Named by key: swiped away while it saved, a plain back would close the page under the sheet.
                navigation.dispatch({
                    ...StackActions.pop(),
                    source: route.key,
                    target: navigation.getState()?.key,
                });
            },
        },
        SILENT
    );
    return (
        <ContentSheet closePlacement="right" title={t("settings.money.goal")}>
            {/* The header's soft edge reaches this far down and blurs the first row. */}
            <View className={Platform.OS === "ios" ? "pt-5" : undefined}>
                <SettingsCard>
                    {GOALS.map((goal) => (
                        <ChoiceRow
                            detail={t(`onboarding.goal.answer.${goal}`)}
                            key={goal}
                            label={t(`onboarding.goal.option.${goal}`)}
                            onPress={() => {
                                if (!saving.current) {
                                    saving.current = true;
                                    haptics("selection");
                                    setMoneyGoal({ db, goal, source: "settings" });
                                }
                            }}
                            selected={goal === chosen}
                        />
                    ))}
                </SettingsCard>
            </View>
        </ContentSheet>
    );
}
