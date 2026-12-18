import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { QUIET_ROW } from "@/components/dashboard/accounts/fields";
import { DateTimeField } from "@/components/ui/date-time-field";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import type { PickOption } from "@/components/ui/pick";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { EntryValues } from "@/lib/entry-writes";

import { useCategoryName } from "../home/format";

export const QUIET_INPUT = "border-transparent! bg-transparent! text-right shadow-none! focus-visible:border-ring!";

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
            className="gap-0"
            onValueChange={(next) => {
                const picked = KINDS.find((each) => each === next);
                if (picked) {
                    onPick(picked);
                }
            }}
            value={value}
        >
            <TabsList
                className={`bg-app-fill p-1 ${wide ? "w-full" : ""}`}
                indicatorClassName="bg-app-hover"
                size="input"
            >
                <TabsTrigger
                    className="text-app-muted hover:text-app-ink data-active:text-app-ink flex-1 px-2"
                    disabled={disabled}
                    value="expense"
                >
                    {kind.expense}
                </TabsTrigger>
                <TabsTrigger
                    className="text-app-muted hover:text-app-ink data-active:text-app-ink flex-1 px-2"
                    disabled={disabled}
                    value="income"
                >
                    {kind.income}
                </TabsTrigger>
                {transfer ? (
                    <TabsTrigger
                        className="text-app-muted hover:text-app-ink data-active:text-app-ink flex-1 px-2"
                        value="transfer"
                    >
                        {kind.transfer}
                    </TabsTrigger>
                ) : null}
            </TabsList>
        </Tabs>
    );
}

export const merchantOf = (ledger: Ledger, values: EntryValues) =>
    values.note.trim() || (ledger.books.categories.find((row) => row.localId === values.categoryId)?.name ?? "");
