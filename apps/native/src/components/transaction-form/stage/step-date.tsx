import { Host } from "@expo/ui/swift-ui";
import { datePickerStyle, labelsHidden } from "@expo/ui/swift-ui/modifiers";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { ZonedDatePicker } from "@/components/zoned-date-picker";

// A fixed box, not `matchContents`: a SwiftUI wheel reports no intrinsic height through the bridge, and an unsized
// host collapses it. Shorter than the keypad, so this step never pushes the sentence off screen.
const WHEEL_HEIGHT = 196;

interface StepDateProps {
    zone: LedgerZone;
    date: Date;
    onChange: (next: Date) => void;
    range?: { start?: Date; end?: Date };
    withTime?: boolean;
}

// Not `compact`: that opens a popover of its own, the presentation the stage exists to remove.
export function StepDate({ date, onChange, range, withTime = false, zone }: StepDateProps) {
    return (
        <Host style={{ height: WHEEL_HEIGHT }}>
            <ZonedDatePicker
                zone={zone}
                displayedComponents={withTime ? ["date", "hourAndMinute"] : ["date"]}
                modifiers={[datePickerStyle("wheel"), labelsHidden()]}
                onDateChange={onChange}
                range={range}
                selection={date}
            />
        </Host>
    );
}
