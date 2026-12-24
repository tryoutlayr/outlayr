import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { DateDialog } from "@/components/material/outlined-date-field";

export interface OriDateSheetProps {
    onChange: (next: Date) => void;
    onClose: () => void;
    open: boolean;
    value: Date;
    zone: LedgerZone;
}

export function OriDateSheet({ onChange, onClose, open, value, zone }: OriDateSheetProps) {
    if (!open) {
        return null;
    }
    return (
        <DateDialog
            onChange={(next) => {
                onChange(next);
                onClose();
            }}
            onDismiss={onClose}
            range={{}}
            value={value}
            zone={zone}
        />
    );
}
