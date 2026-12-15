import { DatePickerDialog, TimePickerDialog } from "@expo/ui/jetpack-compose";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { fromPickerDate, toPickerDate } from "@outlayr/money/zoned-calendar";
import { useState } from "react";
import type { ReactNode } from "react";
import { Keyboard, View } from "react-native";

import { MaterialHost } from "@/components/material-host";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { formatTargetDate, formatTime } from "@/domain/dates";
import { onUtcPickerDay, pickerRange, utcPickerDay } from "@/domain/local-day";
import { useLanguage, useTranslation } from "@/i18n/context";

import { OutlinedSelectField } from "./outlined-field";

// Draws Compose, so import it only from `.android.tsx` files.

interface DateDialogProps {
    zone: LedgerZone;
    /** At `value`'s time of day. */
    onChange: (next: Date) => void;
    onDismiss: () => void;
    /** Inclusive; either end may be open. */
    range: { end?: Date; start?: Date };
    value: Date;
}

// Up for as long as it is mounted, so mount it only while open. `MaterialHost` gives it the app's scheme.
export function DateDialog({ onChange, onDismiss, range, value, zone }: DateDialogProps) {
    return (
        <MaterialHost>
            <DatePickerDialog
                initialDate={utcPickerDay(value, zone)}
                onDateSelected={(picked) => onChange(onUtcPickerDay(picked, value, zone))}
                onDismissRequest={onDismiss}
                selectableDates={pickerRange(range, zone)}
            />
        </MaterialHost>
    );
}

export function TimeDialog({ onChange, onDismiss, value, zone }: Omit<DateDialogProps, "range">) {
    const t = useTranslation();
    const { use24Hour } = useDisplaySettings().state;
    return (
        <MaterialHost matchContents>
            <TimePickerDialog
                confirmButtonLabel={t("common.done")}
                dismissButtonLabel={t("common.cancel")}
                initialDate={toPickerDate(value, zone).toISOString()}
                is24Hour={use24Hour}
                onDateSelected={zone.timeZone === null ? onChange : (picked) => onChange(fromPickerDate(picked, zone))}
                onDismissRequest={onDismiss}
            />
        </MaterialHost>
    );
}

function withinRange(date: Date, { end, start }: DateDialogProps["range"]): Date {
    const floor = start?.getTime() ?? Number.NEGATIVE_INFINITY;
    const ceiling = end?.getTime() ?? Number.POSITIVE_INFINITY;
    return new Date(Math.min(Math.max(date.getTime(), floor), ceiling));
}

interface OutlinedDateFieldProps extends Omit<DateDialogProps, "onDismiss"> {
    label: string;
    onDismiss?: () => void;
    ground?: string;
    trailing?: ReactNode;
    withTime?: boolean;
}

export function OutlinedDateField({
    label,
    onChange,
    onDismiss,
    range,
    value,
    ground,
    trailing,
    withTime = false,
    zone,
}: OutlinedDateFieldProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const [open, setOpen] = useState<"date" | "time" | null>(null);
    const shown = formatTargetDate(value, language, zone);
    const shownTime = formatTime(value, use24Hour, language, zone);
    const settle = (next: Date) => (withTime ? withinRange(next, range) : next);
    const close = () => {
        setOpen(null);
        onDismiss?.();
    };
    const dateField = (
        <OutlinedSelectField
            accessibilityValue={shown}
            dropdown={false}
            ground={ground}
            label={label}
            onPress={() => {
                Keyboard.dismiss();
                setOpen("date");
            }}
            trailing={trailing}
            value={
                <Text className="text-body text-m3-on-surface tabular-nums" numberOfLines={1}>
                    {shown}
                </Text>
            }
        />
    );
    return (
        <>
            {withTime ? (
                <View className="flex-row gap-3">
                    <View className="flex-1">{dateField}</View>
                    <View className="w-32">
                        <OutlinedSelectField
                            accessibilityValue={shownTime}
                            dropdown={false}
                            ground={ground}
                            label={t("transaction.field.time")}
                            onPress={() => {
                                Keyboard.dismiss();
                                setOpen("time");
                            }}
                            value={
                                <Text className="text-body text-m3-on-surface tabular-nums" numberOfLines={1}>
                                    {shownTime}
                                </Text>
                            }
                        />
                    </View>
                </View>
            ) : (
                dateField
            )}
            {open === "date" ? (
                <DateDialog
                    zone={zone}
                    onChange={(next) => {
                        setOpen(null);
                        onChange(settle(next));
                    }}
                    onDismiss={close}
                    range={range}
                    value={value}
                />
            ) : null}
            {open === "time" ? (
                <TimeDialog
                    zone={zone}
                    onChange={(next) => {
                        setOpen(null);
                        onChange(settle(next));
                    }}
                    onDismiss={close}
                    value={value}
                />
            ) : null}
        </>
    );
}
