import CalendarSyncIcon from "@hugeicons-pro/core-stroke-rounded/CalendarSyncIcon";
import MoneyReceive01Icon from "@hugeicons-pro/core-stroke-rounded/MoneyReceive01Icon";
import { StyleSheet, View } from "react-native";

import type { RunwayAccount } from "@/data/runway";
import type { DetectedPayday } from "@/domain/payday-detect";
import { useTranslation } from "@/i18n/context";
import type { PaydayRhythmParam } from "@/screens/payday";

import { ActionRow } from "./action-row";
import { PaydayInvite } from "./payday-invite";
import { PaydaySuggestion } from "./payday-suggestion";

interface DueMissingProps {
    accounts: readonly RunwayAccount[];
    accent: string;
    android: boolean;
    currency: string;
    dateLabel: string;
    hairline: string;
    mutedColor: string;
    onBill: () => void;
    onEditSuggestion: () => void;
    onOpenPayday: (rhythm?: PaydayRhythmParam) => void;
    payVaries: boolean;
    paydays: readonly Date[];
    suggestion: DetectedPayday | null;
    textColor: string;
}

export function DueMissing({
    accounts,
    accent,
    android,
    currency,
    dateLabel,
    hairline,
    mutedColor,
    onBill,
    onEditSuggestion,
    onOpenPayday,
    payVaries,
    paydays,
    suggestion,
    textColor,
}: DueMissingProps) {
    const t = useTranslation();
    const missing = paydays.length === 0;
    const prompt =
        suggestion === null ? (
            <PaydayInvite
                accent={accent}
                android={android}
                dateLabel={dateLabel}
                hairline={hairline}
                mutedColor={mutedColor}
                onOpen={onOpenPayday}
                textColor={textColor}
            />
        ) : (
            <PaydaySuggestion
                // A second job may be next in line, and it must not inherit this one's busy buttons.
                key={suggestion.key}
                accounts={accounts}
                currency={currency}
                onEdit={onEditSuggestion}
                suggestion={suggestion}
            />
        );
    return (
        <View className="pt-5">
            {missing && !payVaries ? (
                prompt
            ) : (
                <>
                    <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
                    {missing && payVaries ? (
                        <ActionRow
                            accentLabel={t("runway.add")}
                            detail={t("runway.missing.payday.detail")}
                            icon={MoneyReceive01Icon}
                            onPress={() => onOpenPayday("varies")}
                            testID="runway-missing-payday"
                            title={t("runway.missing.payday.title")}
                            trailing="add"
                        />
                    ) : null}
                </>
            )}
            <ActionRow
                accentLabel={t("runway.add")}
                detail={t("runway.missing.bills.detail")}
                icon={CalendarSyncIcon}
                onPress={onBill}
                testID="runway-missing-bills"
                title={t("runway.missing.bills.title")}
                trailing="add"
            />
        </View>
    );
}
