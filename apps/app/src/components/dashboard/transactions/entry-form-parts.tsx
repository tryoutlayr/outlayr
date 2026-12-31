import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { QUIET_ROW } from "@/components/dashboard/accounts/fields";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import type { PickOption } from "@/components/ui/pick";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Textarea } from "@/components/ui/textarea";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { EntryProblem, EntryValues } from "@/lib/entry-writes";

import { useCategoryName } from "../home/format";

export const QUIET_INPUT = "border-transparent! bg-transparent! text-right shadow-none!";

export function entryMessages(form: ReturnType<typeof useIntlayer<"dashboard-transactions">>["form"]) {
    return {
        amount: form.amountRequired,
        category: form.categoryRequired,
        date: form.dateRequired,
        fee: form.amountRequired,
        planBelowPaid: form.planBelowPaid,
        planPaid: form.planPaid,
        planTooSmall: form.planTooSmall,
        rate: form.rateRequired,
        rateMissing: form.rateMissing,
        split: form.splitOff,
        time: form.timeRequired,
    } satisfies Record<EntryProblem, (typeof form)[keyof typeof form]>;
}

export function Slot({
    children,
    error,
    htmlFor,
    label,
    labelId,
    quiet,
    wide = false,
}: {
    children: ReactNode;
    error?: ReactNode;
    htmlFor?: string;
    label: ReactNode;
    labelId?: string;
    quiet: boolean;
    wide?: boolean;
}) {
    const wideClass = wide ? "col-span-full" : undefined;
    return (
        <Field className={quiet ? QUIET_ROW : wideClass} data-invalid={error ? true : undefined}>
            <FieldLabel
                className={quiet ? "text-muted-foreground font-normal" : undefined}
                htmlFor={htmlFor}
                id={labelId}
            >
                {label}
            </FieldLabel>
            {children}
            {error ? (
                <FieldError className={quiet ? "text-app-label col-span-full text-right" : "text-app-label"}>
                    {error}
                </FieldError>
            ) : null}
        </Field>
    );
}

export { Pick } from "@/components/ui/pick";
export type { PickOption } from "@/components/ui/pick";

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
    const id = useId();
    return (
        <Slot htmlFor={id} label={form.note} quiet={quiet} wide>
            <Textarea
                className={quiet ? "text-muted-foreground focus:text-foreground min-h-0! py-0! text-right" : undefined}
                id={id}
                minRows={quiet ? 1 : 2}
                onChange={(event) => onChange(event.target.value)}
                placeholder={quiet ? form.noteAdd.value : undefined}
                value={text}
                variant={quiet ? "ghost" : "default"}
            />
        </Slot>
    );
}

type EntryKind = "expense" | "income" | "transfer";

/** Expense or income, plus Transfer where picking it can swap in the transfer form. */
export function KindTabs({
    disabled = false,
    onPick,
    transfer,
    value,
}: {
    disabled?: boolean;
    onPick: (kind: EntryKind) => void;
    transfer: boolean;
    value: EntryKind;
}) {
    const { kind } = useIntlayer("dashboard-transactions");
    return (
        <SegmentedControl
            // Income on the way to Transfer would clear the category, and Transfer swaps the whole form.
            activation="press"
            aria-label={kind.label.value}
            className="h-app-control w-full p-1"
            onValueChange={(next) => next && onPick(next)}
            value={value}
        >
            <SegmentedControlItem disabled={disabled} value="expense">
                {kind.expense}
            </SegmentedControlItem>
            <SegmentedControlItem disabled={disabled} value="income">
                {kind.income}
            </SegmentedControlItem>
            {transfer ? <SegmentedControlItem value="transfer">{kind.transfer}</SegmentedControlItem> : null}
        </SegmentedControl>
    );
}

export const merchantOf = (ledger: Ledger, values: EntryValues) =>
    values.note.trim() || (ledger.books.categories.find((row) => row.localId === values.categoryId)?.name ?? "");
