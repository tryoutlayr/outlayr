import { useState } from "react";

import { DateDialog } from "@/components/material/outlined-date-field";
import { SentenceBlank } from "@/components/sentence/sentence-blank";
import { SentenceValue } from "@/components/sentence/sentence-value";

import type { PaydayDateSlotProps } from "./payday-date-slot";

export type { PaydayDateSlotProps } from "./payday-date-slot";

export function PaydayDateSlot({
    accessibilityLabel,
    emptyLabel,
    flagged,
    onChange,
    range,
    testID,
    value,
    valueLabel,
    zone,
}: PaydayDateSlotProps) {
    const [open, setOpen] = useState(false);
    return (
        <>
            {valueLabel === null ? (
                <SentenceBlank
                    accessibilityLabel={accessibilityLabel}
                    flagged={flagged}
                    label={emptyLabel}
                    onPress={() => setOpen(true)}
                    shake={flagged}
                    testID={testID}
                />
            ) : (
                <SentenceValue
                    accessibilityLabel={accessibilityLabel}
                    flagged={flagged}
                    onPress={() => setOpen(true)}
                    shake={flagged}
                    testID={testID}
                    value={valueLabel}
                />
            )}
            {open ? (
                <DateDialog
                    zone={zone}
                    value={value ?? range.start}
                    range={range}
                    onChange={(next) => {
                        setOpen(false);
                        onChange(next);
                    }}
                    onDismiss={() => setOpen(false)}
                />
            ) : null}
        </>
    );
}
