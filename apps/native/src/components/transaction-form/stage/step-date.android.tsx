import { DateTimePicker } from "@expo/ui/jetpack-compose";
import Clock01Icon from "@hugeicons-pro/core-stroke-rounded/Clock01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { MaterialHost } from "@/components/material-host";
import { TimeDialog } from "@/components/material/outlined-date-field";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { formatTime } from "@/domain/dates";
import { onUtcPickerDay, pickerRange, utcPickerDay } from "@/domain/local-day";
import { useLanguage, useTranslation } from "@/i18n/context";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { StepDate as StepDateBase, dateOutgrowsStage as dateOutgrowsStageBase } from "./step-date";

const PRESSED_ALPHA = 0.1;

// M3's date picker without title or headline: a month row and a weekday row over six weeks, 48dp each.
const CALENDAR_HEIGHT = 392;

// M3 lays the calendar out for this width and cuts Saturday off below it.
const CALENDAR_MIN_WIDTH = 360;
const STAGE_PADDING = 32;

// An edit sheet's header, one line of the sentence, and the stage with its header, calendar, time row and button.
const ROOM_FOR_CALENDAR = 747;

export const dateOutgrowsStage: typeof dateOutgrowsStageBase = (windowHeight, { bottom, top }) =>
    windowHeight - top - bottom < ROOM_FOR_CALENDAR;

export const StepDate: typeof StepDateBase = ({ date, onChange, range, withTime = false, zone }) => {
    const m3 = useMaterialColors();
    const t = useTranslation();
    const { language } = useLanguage();
    const { width: windowWidth } = useWindowDimensions();
    const { use24Hour } = useDisplaySettings().state;
    // Frozen: the calendar owns its selection once mounted, and a new initial date would rebuild it mid-gesture.
    const [initialDay] = useState(() => utcPickerDay(date, zone));
    const [timeOpen, setTimeOpen] = useState(false);

    return (
        <View>
            <MaterialHost
                style={{
                    alignSelf: "center",
                    height: CALENDAR_HEIGHT,
                    // Only a phone gives the calendar up to the window's edges; a tablet's pane has neighbours.
                    minWidth: windowWidth < CALENDAR_MIN_WIDTH + STAGE_PADDING ? CALENDAR_MIN_WIDTH : undefined,
                    width: "100%",
                }}
            >
                <DateTimePicker
                    displayedComponents="date"
                    // The stage and Home's first-expense composer put it on different surfaces.
                    elementColors={{ containerColor: "transparent" }}
                    initialDate={initialDay}
                    // Also fires once on mount with the initial day, which is not a change.
                    onDateSelected={(picked) => {
                        if (picked === null) {
                            return;
                        }
                        const next = onUtcPickerDay(picked, date, zone);
                        if (next.getTime() !== date.getTime()) {
                            onChange(next);
                        }
                    }}
                    selectableDates={range === undefined ? undefined : pickerRange(range, zone)}
                    showHeadline={false}
                    showTitle={false}
                    showVariantToggle={false}
                    variant="picker"
                />
            </MaterialHost>

            {withTime ? (
                <Pressable
                    accessibilityRole="button"
                    android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
                    className="border-m3-outline-variant min-h-14 flex-row items-center gap-4 border-t px-2"
                    onPress={() => setTimeOpen(true)}
                >
                    <HugeiconsIcon color={m3.onSurfaceVariant} icon={Clock01Icon} size={24} />
                    <Text className="text-body text-m3-on-surface flex-1">{t("transaction.field.time")}</Text>
                    <Text className="text-body text-m3-primary font-sans-medium">
                        {formatTime(date, use24Hour, language, zone)}
                    </Text>
                </Pressable>
            ) : null}

            {timeOpen ? (
                <TimeDialog
                    zone={zone}
                    value={date}
                    onChange={(next) => {
                        setTimeOpen(false);
                        onChange(next);
                    }}
                    onDismiss={() => setTimeOpen(false)}
                />
            ) : null}
        </View>
    );
};
