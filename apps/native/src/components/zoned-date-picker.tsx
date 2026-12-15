import { DatePicker } from "@expo/ui/swift-ui";
import type { DatePickerProps } from "@expo/ui/swift-ui";
import { fromPickerDate, toPickerDate } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { pickerRange } from "@/domain/local-day";

interface ZonedDatePickerProps extends DatePickerProps {
    zone: LedgerZone;
    selection: Date;
    onDateChange: (date: Date) => void;
}

export function ZonedDatePicker({ zone, selection, range, onDateChange, ...props }: ZonedDatePickerProps) {
    return (
        <DatePicker
            {...props}
            selection={toPickerDate(selection, zone)}
            range={range && pickerRange(range, zone)}
            onDateChange={
                zone.timeZone === null ? onDateChange : (picked) => onDateChange(fromPickerDate(picked, zone))
            }
        />
    );
}
