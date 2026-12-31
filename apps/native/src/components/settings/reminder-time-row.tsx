import { DateTimePicker } from "@expo/ui/community/datetime-picker";

import { RowShell } from "@/components/list/row-shell";
import { useNow } from "@/data/use-now";
import type { TimeOfDay } from "@/domain/reminder";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

export interface ReminderTimeRowProps {
    onChange: (time: TimeOfDay) => void;
    value: TimeOfDay;
}

export function ReminderTimeRow({ onChange, value }: ReminderTimeRowProps) {
    const nowMs = useNow();
    const colors = useColors();
    const t = useTranslation();

    const pickerValue = new Date(nowMs);
    pickerValue.setHours(value.hour, value.minute, 0, 0);

    return (
        <RowShell title={t("settings.notifications.time")}>
            <DateTimePicker
                accentColor={colors.tint}
                display="compact"
                mode="time"
                onValueChange={(_event, date) => {
                    onChange({
                        hour: date.getHours(),
                        minute: date.getMinutes(),
                    });
                }}
                value={pickerValue}
            />
        </RowShell>
    );
}
