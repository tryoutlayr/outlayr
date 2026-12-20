import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import type { AccountRow } from "@/components/dashboard/accounts/model";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";

export const FOOTER_PILL = "h-auto min-h-9 min-w-0 px-3 py-2 text-center whitespace-normal";
export const LABEL = "data-invalid:text-foreground has-[[aria-invalid=true]]:text-foreground";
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

export function Chips({ children }: { children: ReactNode }) {
    return <div className="flex flex-wrap gap-1.5">{children}</div>;
}

export function Pick({
    children,
    onPress,
    pressed,
    size = "lg",
}: {
    children: ReactNode;
    onPress: () => void;
    pressed: boolean;
    size?: "lg" | "md" | "sm";
}) {
    let toggleSize: "lg" | "default" | "sm" = "sm";
    if (size === "lg") {
        toggleSize = "lg";
    } else if (size === "md") {
        toggleSize = "default";
    }
    return (
        <Toggle
            className="dash-figure h-auto max-w-full min-w-0 px-3 py-1.5 font-sans whitespace-normal"
            onPressedChange={onPress}
            pressed={pressed}
            size={toggleSize}
            variant="outline"
        >
            {children}
        </Toggle>
    );
}

export interface PersonChoice {
    id: string;
    name: string;
}

const NO_PEOPLE: readonly PersonChoice[] = [];

/** Typed like a name: a match picks that person, anything else becomes a new one on save. */
export function PersonField({
    invalid,
    label,
    onText,
    people,
    placeholder,
    quick = NO_PEOPLE,
    text,
}: {
    invalid: boolean;
    label: string;
    onText: (text: string) => void;
    people: readonly PersonChoice[];
    placeholder: string;
    quick?: readonly PersonChoice[];
    text: string;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const picked = matchPerson(people, text);
    return (
        <>
            <InputGroup className="has-[[data-slot][aria-invalid=true]]:ring-3">
                <InputGroupInput
                    aria-invalid={invalid || undefined}
                    aria-label={label}
                    autoComplete="off"
                    onChange={(event) => onText(event.target.value)}
                    placeholder={placeholder}
                    value={text}
                />
                {people.length > 0 ? (
                    <InputGroupAddon align="inline-end" className="pe-1!">
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <Button
                                        aria-label={form.people.value}
                                        className="text-app-muted size-7"
                                        size="icon-sm"
                                        type="button"
                                        variant="ghost"
                                    />
                                }
                            >
                                <HugeiconsIcon icon={ArrowDown01Icon} size={16} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="z-60 max-h-70 w-60 overflow-y-auto">
                                {people.map((person) => (
                                    <DropdownMenuItem key={person.id} onClick={() => onText(person.name)}>
                                        <span className="truncate">{person.name}</span>
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </InputGroupAddon>
                ) : null}
            </InputGroup>
            {quick.length > 0 ? (
                <Chips>
                    {quick.map((person) => (
                        <Pick key={person.id} onPress={() => onText(person.name)} pressed={picked?.id === person.id}>
                            <span className="min-w-0 truncate">{person.name}</span>
                        </Pick>
                    ))}
                </Chips>
            ) : null}
        </>
    );
}

export const matchPerson = (people: readonly PersonChoice[], text: string) => {
    const needle = text.trim().toLocaleLowerCase();
    return needle === "" ? null : (people.find((person) => person.name.trim().toLocaleLowerCase() === needle) ?? null);
};
