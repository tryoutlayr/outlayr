import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { Field } from "panelui-web/field";
import { Tabs } from "panelui-web/tabs";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { QUIET_ROW } from "@/components/dashboard/accounts/fields";
import { DateTimeField } from "@/components/ui/date-time-field";
import type { PickOption } from "@/components/ui/pick";
import { Textarea } from "@/components/ui/textarea";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { EntryValues } from "@/lib/entry-writes";

import { useCategoryName } from "../home/format";

export const QUIET_INPUT = "border-transparent! bg-transparent! text-right shadow-none! focus-visible:border-ring!";

export function Slot({
    children,
    error,
    label,
    quiet,
    wide = false,
}: {
    children: ReactNode;
    error?: ReactNode;
    label: ReactNode;
    quiet: boolean;
    wide?: boolean;
}) {
    const wideClass = wide ? "col-span-full" : undefined;
    return (
        <Field className={quiet ? QUIET_ROW : wideClass} invalid={Boolean(error)}>
            <Field.Label className={quiet ? "text-muted-foreground font-normal" : undefined}>{label}</Field.Label>
            {children}
            {error ? (
                <Field.Error
                    className={quiet ? "text-app-label col-span-full text-right" : "text-app-label"}
                    match
                    role="alert"
                >
                    {error}
                </Field.Error>
            ) : null}
        </Field>
    );
}

export { Pick, SUB_OPTION } from "@/components/ui/pick";
export type { PickOption } from "@/components/ui/pick";

/** The day and time of an entry, through the shared date and time fields. */
export function DateRow({
    onChange,
    onDayInvalid,
    onInvalid,
    quiet,
    text,
}: {
    onChange: (text: string) => void;
    onDayInvalid?: (invalid: boolean) => void;
    onInvalid?: (invalid: boolean) => void;
    quiet: boolean;
    text: string;
}) {
    return (
        <DateTimeField
            onDayInvalid={onDayInvalid}
            onInvalid={onInvalid}
            onValue={onChange}
            quiet={quiet}
            value={text}
        />
    );
}

/** What a repeat setting reads as. */
export function useRepeatNames() {
    const { form } = useIntlayer("dashboard-transactions");
    return {
        [RECURRING_TYPE.daily]: form.repeatDaily.value,
        [RECURRING_TYPE.monthly]: form.repeatMonthly.value,
        [RECURRING_TYPE.none]: form.repeatNone.value,
        [RECURRING_TYPE.weekly]: form.repeatWeekly.value,
        [RECURRING_TYPE.yearly]: form.repeatYearly.value,
    };
}

/** The noun category pickers name in their no-match line. */
export function useCategoryNoun() {
    const { form } = useIntlayer("dashboard-transactions");
    return form.categoryNoun.value;
}

/** Parents, each with its children under it. */
export function useCategoryOptions(
    ledger: Ledger,
    income: boolean,
    iconFor?: (category: Ledger["books"]["categories"][number]) => ReactNode
): PickOption[] {
    const categoryName = useCategoryName();
    const live = ledger.books.categories
        .filter((row) => row.deletedAt === null && row.income === income)
        .toSorted((left, right) => left.sortOrder - right.sortOrder);
    const option = (row: (typeof live)[number]): PickOption => ({
        icon: iconFor ? (
            iconFor(row)
        ) : (
            <i className="size-2 flex-none rounded-full" style={{ backgroundColor: row.color ?? undefined }} />
        ),
        label: categoryName({ id: row.localId, name: row.name ?? "" }),
        value: row.localId,
    });
    return live
        .filter((row) => row.parentId === null)
        .flatMap((parent) => {
            const head = option(parent);
            return [
                head,
                ...live
                    .filter((row) => row.parentId === parent.localId)
                    .map((row) => ({ ...option(row), parent: head.label })),
            ];
        });
}

export const focusAmount = (node: HTMLDivElement | null) => {
    node?.querySelector("input")?.focus();
};

export function NoteSlot({
    onChange,
    quiet,
    text,
}: {
    onChange: (text: string) => void;
    quiet: boolean;
    text: string;
}) {
    const { form } = useIntlayer("dashboard-transactions");
    return (
        <Slot label={form.note} quiet={quiet} wide>
            <Textarea
                className={quiet ? "text-muted-foreground focus:text-foreground min-h-0! py-0! text-right" : undefined}
                minRows={quiet ? 1 : 2}
                onChange={(event) => onChange(event.target.value)}
                placeholder={quiet ? form.noteAdd.value : undefined}
                value={text}
                variant={quiet ? "ghost" : "default"}
            />
        </Slot>
    );
}

const KINDS = ["expense", "income", "transfer"] as const;
type EntryKind = (typeof KINDS)[number];

/** Expense or income, plus Transfer where picking it can swap in the transfer form. */
export function KindTabs({
    disabled = false,
    onPick,
    transfer,
    value,
    wide,
}: {
    disabled?: boolean;
    onPick: (kind: EntryKind) => void;
    transfer: boolean;
    value: EntryKind;
    wide: boolean;
}) {
    const { kind } = useIntlayer("dashboard-transactions");
    return (
        <Tabs
            onValueChange={(next) => {
                const picked = KINDS.find((each) => each === next);
                if (picked) {
                    onPick(picked);
                }
            }}
            value={value}
        >
            <Tabs.List className={wide ? "w-full [&>*]:flex-1" : undefined}>
                <Tabs.Trigger disabled={disabled} value="expense">
                    {kind.expense}
                </Tabs.Trigger>
                <Tabs.Trigger disabled={disabled} value="income">
                    {kind.income}
                </Tabs.Trigger>
                {transfer ? <Tabs.Trigger value="transfer">{kind.transfer}</Tabs.Trigger> : null}
            </Tabs.List>
        </Tabs>
    );
}

export const merchantOf = (ledger: Ledger, values: EntryValues) =>
    values.note.trim() || (ledger.books.categories.find((row) => row.localId === values.categoryId)?.name ?? "");
