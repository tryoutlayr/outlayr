import CalendarSyncIcon from "@hugeicons-pro/core-stroke-rounded/CalendarSyncIcon";
import MoneyReceive01Icon from "@hugeicons-pro/core-stroke-rounded/MoneyReceive01Icon";
import { StyleSheet, View } from "react-native";

import { useTranslation } from "@/i18n/context";
import type { PaydayRhythmParam } from "@/screens/payday";

import { ActionRow } from "./action-row";
import { PaydayInvite } from "./payday-invite";

interface DueMissingProps {
    accent: string;
    android: boolean;
    dateLabel: string;
    hairline: string;
    mutedColor: string;
    onBill: () => void;
    onOpenPayday: (rhythm?: PaydayRhythmParam) => void;
    payVaries: boolean;
    paydays: readonly Date[];
    textColor: string;
}

export function DueMissing({
    accent,
    android,
    dateLabel,
    hairline,
    mutedColor,
    onBill,
    onOpenPayday,
    payVaries,
    paydays,
    textColor,
}: DueMissingProps) {
    const t = useTranslation();
    const missing = paydays.length === 0;
    return (
        <View className="pt-5">
            {missing && !payVaries ? (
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
