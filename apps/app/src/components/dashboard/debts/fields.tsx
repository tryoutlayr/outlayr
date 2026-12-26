import { useIntlayer } from "react-intlayer";

import type { AccountRow } from "@/components/dashboard/accounts/model";
import { DateField } from "@/components/ui/date-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const NONE = "none";

export function DayField({
    day,
    invalid = false,
    label,
    max,
    min,
    onDay,
    onInvalid,
}: {
    day: string;
    invalid?: boolean;
    label: string;
    max?: string;
    min?: string;
    onDay: (day: string) => void;
    onInvalid?: (invalid: boolean) => void;
}) {
    return (
        <DateField
            ariaLabel={label}
            invalid={invalid}
            max={max}
            min={min}
            onInvalid={onInvalid}
            onValue={onDay}
            value={day}
        />
    );
}

/** An account, or Outside Outlayr for money that moved outside every account. */
export function AccountPick({
    label,
    onPick,
    rows,
    value,
}: {
    label: string;
    onPick: (id: string | null) => void;
    rows: readonly AccountRow[];
    value: string | null;
}) {
    const { detail } = useIntlayer("dashboard-debts");
    const items = [
        { label: detail.outside.value, value: NONE },
        ...rows.map((row) => ({ label: row.name, value: row.id })),
    ];
    return (
        <Select
            items={items}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next === NONE ? null : next);
                }
            }}
            value={value ?? NONE}
        >
            <SelectTrigger aria-label={label} className="w-full">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={NONE}>{detail.outside}</SelectItem>
                {rows.map((row) => (
                    <SelectItem className="data-selected:bg-app-fill" key={row.id} value={row.id}>
                        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="min-w-0 truncate">{row.name}</span>
                            <span className="text-app-muted text-app-caption font-mono">{row.currency}</span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

export interface PersonChoice {
    id: string;
    name: string;
}

export const matchPerson = (people: readonly PersonChoice[], text: string) => {
    const needle = text.trim().toLocaleLowerCase();
    return needle === "" ? null : (people.find((person) => person.name.trim().toLocaleLowerCase() === needle) ?? null);
};
