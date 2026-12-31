import { decimalsFor } from "@outlayr/money/currency";
import { fromWall, wallDay, wallNoon } from "@outlayr/money/ledger-zone";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { walk } from "@outlayr/money/schedule";
import { monthlyChargeCount } from "@outlayr/money/subscription-cost";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NumberField, useNumberDraft } from "@/components/ui/number-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsPanels, TabsTrigger } from "@/components/ui/tabs";
import { useNumberLocale } from "@/lib/exchange-locale";
import { money, addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import type { Schedule } from "@/lib/recurring";
import { draftProblems } from "@/lib/recurring-writes";
import type { DraftProblem, ScheduleDraft } from "@/lib/recurring-writes";
import { cn } from "@/lib/utils";

import { GoalMoneyField } from "../goals/goal-money-field";
import { ANSWER, ScheduleAskBody, useScheduleAsk } from "./ask";
import type { ScheduleAskView } from "./ask";
import { FormShell, usePhoneDialog } from "./dialog-shell";
import { useDay, useRepeatText } from "./parts";
import { AccountPick, CategoryPick } from "./picks";

const suffixOf = (rule: string) => {
    switch (rule) {
        case "one": {
            return "st";
        }
        case "two": {
            return "nd";
        }
        case "few": {
            return "rd";
        }
        default: {
            return "th";
        }
    }
};

const ordinalOf = (day: number, locale: string) => {
    if (!locale.startsWith("en")) {
        return String(day);
    }
    return `${day}${suffixOf(new Intl.PluralRules("en-US", { type: "ordinal" }).select(day))}`;
};

const PREVIEW = 3;
const MAX_EVERY = 99;

const amountText = (amount: number, currency: string, locale: string) => money(amount, currency, "auto", true, locale);

const UNITS = [
    { key: "day", type: RECURRING_TYPE.daily },
    { key: "week", type: RECURRING_TYPE.weekly },
    { key: "month", type: RECURRING_TYPE.monthly },
    { key: "year", type: RECURRING_TYPE.yearly },
] as const;

const PRESETS = [
    { key: "daily", type: RECURRING_TYPE.daily },
    { key: "weekly", type: RECURRING_TYPE.weekly },
    { key: "monthly", type: RECURRING_TYPE.monthly },
    { key: "yearly", type: RECURRING_TYPE.yearly },
] as const;

/** A half-typed figure has no price until it publishes, so the list stays unpriced rather than showing the prefix. */
const previewAmount = (pending: boolean, amount: number, currency: string, locale: string) =>
    pending || amount <= 0 ? "" : amountText(amount, currency, locale);

interface Values {
    accountId: string | null;
    amount: number | null;
    categoryId: string | null;
    details: string;
    endDay: string | null;
    every: number;
    income: boolean;
    note: string;
    startDay: string;
    type: number;
}

export interface FormTarget {
    key: string;
    schedule: Schedule | null;
}

interface Preview {
    day: string;
    short: boolean;
}

/** The first charges a chain would land on, flagging the ones a short month pulled back. */
export function previewOf(values: Pick<Values, "endDay" | "every" | "startDay" | "type">, count: number): Preview[] {
    const start = wallNoon(values.startDay);
    const anchor = Number(values.startDay.slice(8, 10));
    const found: Preview[] = [{ day: values.startDay, short: false }];
    for (const wallMs of walk({ anchor, endDay: values.endDay, every: values.every, start, type: values.type })) {
        if (found.length >= count) {
            break;
        }
        const day = wallDay(new Date(wallMs));
        const clamped = values.type !== RECURRING_TYPE.daily && values.type !== RECURRING_TYPE.weekly;
        found.push({ day, short: clamped && Number(day.slice(8, 10)) < anchor });
    }
    return found;
}

export function DayField({
    disabled = false,
    invalid = false,
    label,
    onChange,
    onInvalid,
    value,
}: {
    disabled?: boolean;
    invalid?: boolean;
    label: string;
    onChange: (day: string) => void;
    onInvalid?: (invalid: boolean) => void;
    value: string;
}) {
    return (
        <DateField
            ariaLabel={label}
            disabled={disabled}
            invalid={invalid}
            onInvalid={onInvalid}
            onValue={onChange}
            value={value}
        />
    );
}

function Slot({
    children,
    error,
    htmlFor,
    label,
}: {
    children: ReactNode;
    error?: ReactNode;
    htmlFor?: string;
    label: ReactNode;
}) {
    return (
        <Field className="min-w-0 gap-1.5" data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
            {children}
            {error ? <FieldError>{error}</FieldError> : null}
        </Field>
    );
}

function PreviewList({ amount, rows }: { amount: string; rows: readonly Preview[] }) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const days = useDay();
    return (
        <div className="flex flex-col">
            {rows.map((row) => (
                <div className="flex min-h-9.5 items-center gap-2 border-b last:border-0" key={row.day}>
                    <span className="dash-figure text-app-label">{days.day(row.day, row.day)}</span>
                    {row.short ? (
                        <span className="text-muted-foreground text-app-caption">· {copy.form.shortMonth}</span>
                    ) : null}
                    {amount === "" ? null : <span className="dash-figure text-app-label ms-auto">{amount}</span>}
                </div>
            ))}
        </div>
    );
}

interface EndingProps {
    onChange: (endDay: string | null) => void;
    onInvalid: (invalid: boolean) => void;
    values: Pick<Values, "endDay" | "startDay">;
}

function endingOnChange({ onChange, onInvalid, values }: EndingProps) {
    return (next: string | null) => {
        if (next === "never") {
            onInvalid(false);
            onChange(null);
        } else if (next === "date" && values.endDay === null) {
            onChange(addDays(values.startDay, 365));
        }
    };
}

function EndingSelect({ onChange, onInvalid, values }: EndingProps) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const choice = values.endDay === null ? "never" : "date";
    const items = [
        { label: copy.form.never.value, value: "never" },
        { label: copy.form.onDate.value, value: "date" },
    ];
    return (
        <Select items={items} onValueChange={endingOnChange({ onChange, onInvalid, values })} value={choice}>
            <SelectTrigger aria-label={copy.fields.ending.value}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        {item.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function EndingTabs({ onChange, onInvalid, values }: EndingProps) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const choice = values.endDay === null ? "never" : "date";
    return (
        <Tabs className="gap-0" onValueChange={endingOnChange({ onChange, onInvalid, values })} value={choice}>
            <TabsList aria-label={copy.fields.ending.value} className="w-full p-1" size="input">
                <TabsTrigger className="flex-1" value="never">
                    {copy.form.never}
                </TabsTrigger>
                <TabsTrigger className="flex-1" value="date">
                    {copy.form.onDate}
                </TabsTrigger>
            </TabsList>
        </Tabs>
    );
}

type CustomDraft = Pick<Values, "endDay" | "every" | "startDay" | "type">;

function CustomFields({
    customDraft,
    customStartShownInvalid,
    customEndShownInvalid,
    locked,
    onChange,
    onEndInvalid,
    onEveryDraft,
    onStartInvalid,
    shownAmount,
}: {
    customDraft: CustomDraft;
    customEndShownInvalid: boolean;
    customStartShownInvalid: boolean;
    locked: boolean;
    onChange: (next: CustomDraft) => void;
    onEndInvalid: (invalid: boolean) => void;
    onEveryDraft: ReturnType<typeof useNumberDraft>["report"];
    onStartInvalid: (invalid: boolean) => void;
    shownAmount: string;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const { numberRange } = useIntlayer("fields");
    const rows = previewOf(customDraft, PREVIEW);
    const short = rows.some((row) => row.short);
    const anchor = Number(customDraft.startDay.slice(8, 10));
    const badEnd = customDraft.endDay !== null && customDraft.endDay <= customDraft.startDay;
    const days = useDay();
    let endingError: ReactNode = null;
    if (badEnd) {
        endingError = copy.form.errors.endingCustom({ date: days.day(customDraft.startDay, ledger.today) }).value;
    } else if (customEndShownInvalid) {
        endingError = copy.form.errors.date;
    }
    const unitItems: { label: string; value: string }[] = UNITS.map((each) => ({
        label: copy.form.units[each.key].value,
        value: String(each.type),
    }));
    return (
        <>
            <div className="grid grid-cols-2 gap-3.5">
                <NumberField
                    error={numberRange({ max: MAX_EVERY, min: 1 })}
                    label={copy.fields.every}
                    max={MAX_EVERY}
                    min={1}
                    onDraft={onEveryDraft}
                    onValue={(every) => onChange({ ...customDraft, every })}
                    value={customDraft.every}
                />
                <Slot label={copy.fields.unit}>
                    <Select
                        items={unitItems}
                        onValueChange={(next) => {
                            const picked = UNITS.find((each) => String(each.type) === next);
                            if (picked) {
                                onChange({ ...customDraft, type: picked.type });
                            }
                        }}
                        value={String(customDraft.type)}
                    >
                        <SelectTrigger aria-label={copy.fields.unit.value}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {unitItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                    {item.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Slot>
            </div>
            <Slot error={customStartShownInvalid ? copy.form.errors.date : null} label={copy.fields.firstPayment}>
                <DayField
                    disabled={locked}
                    invalid={customStartShownInvalid}
                    label={copy.fields.firstPayment.value}
                    onChange={(startDay) => onChange({ ...customDraft, startDay })}
                    onInvalid={onStartInvalid}
                    value={customDraft.startDay}
                />
            </Slot>
            <div className="flex flex-col gap-2">
                <span className="text-app-body text-app-ink font-medium">{copy.fields.ending}</span>
                <EndingTabs
                    onChange={(endDay) => onChange({ ...customDraft, endDay })}
                    onInvalid={onEndInvalid}
                    values={customDraft}
                />
                <TabsPanels>
                    {customDraft.endDay === null ? null : (
                        <Slot error={endingError} label={copy.fields.endDate}>
                            <DayField
                                invalid={endingError !== null}
                                label={copy.fields.endDate.value}
                                onChange={(endDay) => onChange({ ...customDraft, endDay })}
                                onInvalid={onEndInvalid}
                                value={customDraft.endDay}
                            />
                        </Slot>
                    )}
                </TabsPanels>
            </div>
            <Slot label={copy.fields.nextCharges}>
                <PreviewList amount={shownAmount} rows={rows} />
                {short ? (
                    <p className="text-muted-foreground text-app-caption">
                        {copy.form.shortNote({ date: ordinalOf(anchor, locale) }).value}
                    </p>
                ) : null}
            </Slot>
        </>
    );
}

function MainFields({
    amount,
    amountError,
    amountInvalid,
    categoryError,
    currency,
    nameError,
    nameId,
    onAmountDraft,
    onAmount,
    onCategory,
    onCustom,
    onEndInvalid,
    onStartInvalid,
    onValues,
    problems,
    schedule,
    shownAmount,
    startShownInvalid,
    endShownInvalid,
    values,
}: {
    amount: number | null;
    amountError: ReactNode;
    amountInvalid: boolean;
    categoryError?: ReactNode;
    currency: string;
    nameError?: ReactNode;
    nameId: string;
    onAmountDraft: (pending: boolean) => void;
    onAmount: (amount: number | null) => void;
    onCategory: (id: string) => void;
    onCustom: () => void;
    onEndInvalid: (invalid: boolean) => void;
    onStartInvalid: (invalid: boolean) => void;
    onValues: (patch: Partial<Values>) => void;
    problems: Set<DraftProblem>;
    schedule: Schedule | null;
    shownAmount: string;
    startShownInvalid: boolean;
    endShownInvalid: boolean;
    values: Values;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const repeat = useRepeatText();
    const noteId = useId();
    const { errors } = copy.form;
    const preset = values.every === 1 ? PRESETS.find((each) => each.type === values.type) : undefined;
    const customValue = `custom:${values.type}:${values.every}`;
    const repeatItems: { label: string; value: string }[] = [
        ...PRESETS.map((each) => ({ label: copy.repeat[each.key].value, value: each.key })),
        ...(preset ? [] : [{ label: repeat.short(values.type, values.every), value: customValue }]),
        { label: copy.form.custom.value, value: "custom" },
    ];
    let endingError: ReactNode = null;
    if (problems.has("ending")) {
        endingError = schedule ? errors.endingEdit : errors.endingNew;
    } else if (endShownInvalid) {
        endingError = errors.date;
    }
    const startError = startShownInvalid ? errors.date : null;
    return (
        <>
            {schedule ? null : (
                <Tabs
                    className="gap-0"
                    onValueChange={(next) => onValues({ categoryId: null, income: next === "income" })}
                    value={values.income ? "income" : "expense"}
                >
                    <TabsList aria-label={copy.form.direction.value} className="w-full p-1" size="input">
                        <TabsTrigger className="flex-1" value="expense">
                            {copy.form.expense}
                        </TabsTrigger>
                        <TabsTrigger className="flex-1" value="income">
                            {copy.form.income}
                        </TabsTrigger>
                    </TabsList>
                </Tabs>
            )}
            <Slot error={nameError} htmlFor={nameId} label={copy.fields.name}>
                <Input
                    aria-invalid={problems.has("name") || undefined}
                    autoFocus={schedule === null}
                    id={nameId}
                    onChange={(event) => onValues({ note: event.target.value })}
                    placeholder={copy.form.namePlaceholder.value}
                    value={values.note}
                />
            </Slot>
            <div className="grid grid-cols-2 gap-3.5">
                <GoalMoneyField
                    requiredMessage={copy.form.errors.amountRequired}
                    amount={amount}
                    currency={currency}
                    error={amountError}
                    invalid={amountInvalid}
                    label={copy.fields.amount}
                    onDraft={onAmountDraft}
                    onAmount={onAmount}
                />
                <Slot label={copy.fields.account}>
                    <AccountPick onPick={(accountId) => onValues({ accountId })} value={values.accountId} />
                </Slot>
            </div>
            <div className="grid grid-cols-2 gap-3.5">
                <Slot error={categoryError} label={copy.fields.category}>
                    <CategoryPick
                        income={values.income}
                        invalid={problems.has("category")}
                        onPick={onCategory}
                        value={values.categoryId}
                    />
                </Slot>
                <Slot label={copy.fields.repeats}>
                    <Select
                        items={repeatItems}
                        onValueChange={(next) => {
                            const picked = PRESETS.find((each) => each.key === next);
                            if (picked) {
                                onValues({ every: 1, type: picked.type });
                            } else if (next === "custom") {
                                onCustom();
                            }
                        }}
                        value={preset ? preset.key : customValue}
                    >
                        <SelectTrigger aria-label={copy.fields.repeats.value}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {repeatItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                    {item.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Slot>
            </div>
            <div
                className={cn(
                    "grid grid-cols-2 gap-3.5",
                    values.endDay !== null && "@min-[450px]:grid-cols-[1fr_.85fr_1.2fr]"
                )}
            >
                <Slot error={startError} label={schedule ? copy.fields.nextCharge : copy.fields.firstPayment}>
                    <DayField
                        disabled={schedule?.pause != null}
                        invalid={startShownInvalid}
                        label={(schedule ? copy.fields.nextCharge : copy.fields.firstPayment).value}
                        onChange={(startDay) => onValues({ startDay })}
                        onInvalid={onStartInvalid}
                        value={values.startDay}
                    />
                </Slot>
                <Slot label={copy.fields.ending}>
                    <EndingSelect
                        onChange={(endDay) => onValues({ endDay })}
                        onInvalid={onEndInvalid}
                        values={values}
                    />
                </Slot>
                {values.endDay === null ? null : (
                    <div className="col-span-2 @min-[450px]:col-span-1">
                        <Slot error={endingError} label={copy.fields.endDate}>
                            <DayField
                                invalid={endingError !== null}
                                label={copy.fields.endDate.value}
                                onChange={(endDay) => onValues({ endDay })}
                                onInvalid={onEndInvalid}
                                value={values.endDay}
                            />
                        </Slot>
                    </div>
                )}
            </div>
            <Slot htmlFor={noteId} label={copy.fields.note}>
                <Input
                    id={noteId}
                    onChange={(event) => onValues({ details: event.target.value })}
                    value={values.details}
                />
            </Slot>
            <Slot label={copy.fields.nextCharges}>
                <PreviewList amount={shownAmount} rows={previewOf(values, schedule ? 2 : PREVIEW)} />
                {schedule ? <p className="text-muted-foreground text-app-caption">{copy.form.keepNote}</p> : null}
            </Slot>
        </>
    );
}

/** A schedule keeps its own currency until the account changes, then the picked account's wins. */
function useCurrency(schedule: Schedule | null, accountId: string | null) {
    const { ledger } = useDashboard();
    const account = ledger.books.accounts.find((row) => row.localId === accountId);
    const kept = schedule && accountId === schedule.seed.accountId ? schedule.seed.currency : null;
    return kept ?? account?.currency ?? ledger.currency;
}

function valuesOf(schedule: Schedule | null, today: string): Values {
    if (!schedule) {
        return {
            accountId: null,
            amount: null,
            categoryId: null,
            details: "",
            endDay: null,
            every: 1,
            income: false,
            note: "",
            startDay: today,
            type: RECURRING_TYPE.monthly,
        };
    }
    const { chain, seed } = schedule;
    const next = schedule.next?.day ?? schedule.due.at(0)?.day ?? addDays(today, 1);
    return {
        accountId: seed.accountId,
        amount: seed.amount,
        categoryId: seed.categoryId,
        details: schedule.carrier?.details ?? seed.details ?? "",
        endDay: chain.endDay,
        every: chain.every,
        income: seed.income,
        note: seed.note,
        startDay: next,
        type: chain.type,
    };
}

function scheduleTitle(
    confirmView: ScheduleAskView | null,
    custom: boolean,
    schedule: Schedule | null,
    copy: ReturnType<typeof useIntlayer<"dashboard-recurring-dialogs">>
): ReactNode {
    if (confirmView) {
        const { title } = confirmView;
        return title;
    }
    if (custom) {
        return copy.form.customTitle;
    }
    if (schedule) {
        return copy.form.editTitle({ name: schedule.name });
    }
    return copy.form.add;
}

function scheduleConfirmDescription(
    confirmView: ScheduleAskView | null,
    stepDir: "next" | "prev" | undefined
): ReactNode {
    if (!confirmView) {
        return undefined;
    }
    return (
        <span className="app-step-in block" data-step={stepDir ?? "next"}>
            <ScheduleAskBody view={confirmView} />
        </span>
    );
}

function ScheduleFooter({
    applyCustom,
    backFromStop,
    cancelStopRef,
    confirmView,
    custom,
    customBadEnd,
    customEndShownInvalid,
    customStartShownInvalid,
    endShownInvalid,
    leaveCustom,
    onClose,
    problems,
    save,
    schedule,
    startShownInvalid,
}: {
    applyCustom: () => void;
    backFromStop: () => void;
    cancelStopRef: RefObject<HTMLButtonElement | null>;
    confirmView: ScheduleAskView | null;
    custom: boolean;
    customBadEnd: boolean;
    customEndShownInvalid: boolean;
    customStartShownInvalid: boolean;
    endShownInvalid: boolean;
    leaveCustom: () => void;
    onClose: () => void;
    problems: Set<DraftProblem>;
    save: () => void;
    schedule: Schedule | null;
    startShownInvalid: boolean;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    if (confirmView) {
        const { action, actionVariant, approve } = confirmView;
        return (
            <>
                <Button className={ANSWER} onClick={backFromStop} ref={cancelStopRef} type="button" variant="secondary">
                    {copy.actions.cancel}
                </Button>
                <Button className={ANSWER} onClick={approve} type="button" variant={actionVariant}>
                    {action}
                </Button>
            </>
        );
    }
    if (custom) {
        // Keyed, or React turns the focused Done into the form's Save and a held Enter runs on into saving.
        return (
            <>
                <Button key="custom-back" onClick={leaveCustom} type="button" variant="secondary">
                    {copy.form.back}
                </Button>
                <Button
                    disabled={customBadEnd || customStartShownInvalid || customEndShownInvalid}
                    key="custom-done"
                    onClick={applyCustom}
                    type="button"
                >
                    {copy.form.done}
                </Button>
            </>
        );
    }
    return (
        <>
            <Button onClick={onClose} type="button" variant="secondary">
                {copy.actions.cancel}
            </Button>
            <Button disabled={problems.size > 0 || startShownInvalid || endShownInvalid} onClick={save} type="button">
                {schedule ? copy.actions.save : copy.form.add}
            </Button>
        </>
    );
}

function FormBody({
    finalFocus,
    onClose,
    onExited,
    onSave,
    onStop,
    open,
    target,
}: {
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    onExited: () => void;
    onSave: (schedule: Schedule | null, draft: ScheduleDraft) => void;
    onStop: (schedule: Schedule) => void;
    open: boolean;
    target: FormTarget;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const { money: moneyFormat } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const { locale } = useLocale();
    const phone = usePhoneDialog();
    const { schedule } = target;
    const [values, setValues] = useState(() => valuesOf(schedule, ledger.today));
    const [custom, setCustom] = useState(false);
    const [customDraft, setCustomDraft] = useState<CustomDraft>(() => ({
        endDay: values.endDay,
        every: values.every,
        startDay: values.startDay,
        type: values.type,
    }));
    const [stopping, setStopping] = useState(false);
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    const stopButtonRef = useRef<HTMLButtonElement>(null);
    const cancelStopRef = useRef<HTMLButtonElement>(null);
    const [tried, setTried] = useState(false);
    const startInvalid = useRef(false);
    const [startShownInvalid, setStartShownInvalid] = useState(false);
    const endInvalid = useRef(false);
    const [endShownInvalid, setEndShownInvalid] = useState(false);
    const customStartInvalid = useRef(false);
    const [customStartShownInvalid, setCustomStartShownInvalid] = useState(false);
    const customEndInvalid = useRef(false);
    const everyDraft = useNumberDraft();
    const [customEndShownInvalid, setCustomEndShownInvalid] = useState(false);
    const amountDraft = useAmountDraft();
    const nameId = useId();
    const currency = useCurrency(schedule, values.accountId);
    const ask = useScheduleAsk({
        kind: "stop",
        onApprove: onStop,
        onClose: () => setStopping(false),
        open: stopping,
        schedule,
    });
    const openStop = () => {
        setStepDir("next");
        setStopping(true);
    };
    const backFromStop = () => {
        setStepDir("prev");
        setStopping(false);
    };
    useOnChange([stopping], () => {
        if (stopping) {
            cancelStopRef.current?.focus();
        } else {
            stopButtonRef.current?.focus();
        }
    });
    // A figure entered in the old account's currency must match the new currency's precision as shown.
    useOnChange([currency], () => {
        setValues({
            ...values,
            amount: values.amount === null ? null : roundMoney(values.amount, decimalsFor(currency)),
        });
    });
    const onStartInvalid = (invalid: boolean) => {
        startInvalid.current = invalid;
        setStartShownInvalid((last) => (last === invalid ? last : invalid));
    };
    const onEndInvalid = (invalid: boolean) => {
        endInvalid.current = invalid;
        setEndShownInvalid((last) => (last === invalid ? last : invalid));
    };
    const onCustomStartInvalid = (invalid: boolean) => {
        customStartInvalid.current = invalid;
        setCustomStartShownInvalid((last) => (last === invalid ? last : invalid));
    };
    const onCustomEndInvalid = (invalid: boolean) => {
        customEndInvalid.current = invalid;
        setCustomEndShownInvalid((last) => (last === invalid ? last : invalid));
    };
    const { amount } = values;
    const { offsetAt } = ledger;
    const draft: ScheduleDraft = {
        accountId: values.accountId,
        amount: amount ?? 0,
        categoryId: values.categoryId,
        currency,
        date: fromWall(wallNoon(values.startDay), offsetAt),
        details: values.details,
        endDate: values.endDay === null ? null : fromWall(wallNoon(values.endDay), offsetAt),
        every: values.every,
        income: values.income,
        note: values.note,
        type: values.type,
    };
    const problems = new Set<DraftProblem>(tried ? draftProblems(draft) : []);
    if (tried && amountDraft.pending) {
        problems.add("amount");
    }
    const perMonth = draft.amount * monthlyChargeCount(values.type, values.every);
    const shownAmount = previewAmount(amountDraft.pending, draft.amount, currency, numberLocale);
    const set = (patch: Partial<Values>) => setValues({ ...values, ...patch });
    const customBadEnd = customDraft.endDay !== null && customDraft.endDay <= customDraft.startDay;
    const openCustom = () => {
        setCustomDraft({
            endDay: values.endDay,
            every: values.every,
            startDay: values.startDay,
            type: values.type,
        });
        customStartInvalid.current = false;
        setCustomStartShownInvalid(false);
        customEndInvalid.current = false;
        setCustomEndShownInvalid(false);
        everyDraft.report("saveable");
        setCustom(true);
    };
    const save = () => {
        setTried(true);
        if (amountDraft.held.current) {
            return;
        }
        if (!startInvalid.current && !endInvalid.current && draftProblems(draft).length === 0) {
            onSave(schedule, draft);
        }
    };
    const applyCustom = () => {
        if (customBadEnd || customStartInvalid.current || customEndInvalid.current || everyDraft.held()) {
            return;
        }
        setValues({ ...values, ...customDraft });
        setCustom(false);
    };
    let amountError: ReactNode = null;
    if (problems.has("amount")) {
        amountError = copy.form.errors.amount({ zero: amountText(0, currency, numberLocale) }).value;
    }
    const showStop = schedule?.state === "active";
    let additions: ReactNode = null;
    if (perMonth > 0 && !amountDraft.pending) {
        const formatted = moneyFormat(perMonth, currency);
        const text = copy.form.adds({ amount: formatted }).value;
        additions = (
            <span className="text-muted-foreground text-app-label">
                {text.split(formatted).flatMap((part, index) =>
                    index === 0
                        ? [part]
                        : [
                              <b className="dash-figure text-app-ink font-medium" key={`${locale}-${index}`}>
                                  {formatted}
                              </b>,
                              part,
                          ]
                )}
            </span>
        );
    }
    const confirmView = stopping ? ask : null;
    let footerLead: ReactNode = null;
    if (!custom && !stopping) {
        footerLead = showStop ? null : additions;
        if (showStop && !phone) {
            footerLead = (
                <Button
                    className="text-destructive hover:text-destructive px-0"
                    onClick={openStop}
                    ref={stopButtonRef}
                    type="button"
                    variant="ghost"
                >
                    {copy.actions.stop}
                </Button>
            );
        }
    }
    const title = scheduleTitle(confirmView, custom, schedule, copy);
    const mainBody = (
        <MainFields
            amount={amount}
            amountError={amountError}
            amountInvalid={problems.has("amount")}
            categoryError={problems.has("category") ? copy.form.errors.category : null}
            currency={currency}
            endShownInvalid={endShownInvalid}
            nameError={problems.has("name") ? copy.form.errors.name : null}
            nameId={nameId}
            onAmount={(next) => set({ amount: next })}
            onAmountDraft={amountDraft.report}
            onCategory={(categoryId) => set({ categoryId })}
            onCustom={openCustom}
            onEndInvalid={onEndInvalid}
            onStartInvalid={onStartInvalid}
            onValues={set}
            problems={problems}
            schedule={schedule}
            shownAmount={shownAmount}
            startShownInvalid={startShownInvalid}
            values={values}
        />
    );
    const customBody = (
        <CustomFields
            customDraft={customDraft}
            customEndShownInvalid={customEndShownInvalid}
            customStartShownInvalid={customStartShownInvalid}
            locked={schedule?.pause != null}
            onChange={setCustomDraft}
            onEndInvalid={onCustomEndInvalid}
            onEveryDraft={everyDraft.report}
            onStartInvalid={onCustomStartInvalid}
            shownAmount={shownAmount}
        />
    );
    const footer = (
        <ScheduleFooter
            applyCustom={applyCustom}
            backFromStop={backFromStop}
            cancelStopRef={cancelStopRef}
            confirmView={confirmView}
            custom={custom}
            customBadEnd={customBadEnd}
            customEndShownInvalid={customEndShownInvalid}
            customStartShownInvalid={customStartShownInvalid}
            endShownInvalid={endShownInvalid}
            leaveCustom={() => setCustom(false)}
            onClose={onClose}
            problems={problems}
            save={save}
            schedule={schedule}
            startShownInvalid={startShownInvalid}
        />
    );
    return (
        <FormShell
            confirming={confirmView !== null}
            description={scheduleConfirmDescription(confirmView, stepDir)}
            finalFocus={finalFocus}
            footer={footer}
            footerLead={footerLead}
            onClose={stopping ? backFromStop : onClose}
            onExited={onExited}
            open={open}
            title={title}
        >
            <div
                className={cn(
                    stopping ? "hidden" : "flex min-w-0 flex-col gap-3.5",
                    !stopping && stepDir === "prev" && "app-step-in"
                )}
                data-step={stepDir}
            >
                <div className={custom ? "hidden" : "contents"}>{mainBody}</div>
                {custom ? customBody : null}
                {phone && !custom && showStop ? (
                    <Button
                        className="text-destructive hover:text-destructive h-11 w-full"
                        onClick={openStop}
                        ref={stopButtonRef}
                        type="button"
                        variant="ghost"
                    >
                        {copy.actions.stop}
                    </Button>
                ) : null}
            </div>
        </FormShell>
    );
}

export function ScheduleForm({
    addFocus,
    editFocus,
    onClose,
    onSave,
    onStop,
    target,
}: {
    addFocus: () => HTMLElement | null;
    /** Null keeps the default return to the Edit opener. */
    editFocus: () => HTMLElement | null;
    onClose: () => void;
    onSave: (schedule: Schedule | null, draft: ScheduleDraft) => void;
    onStop: (schedule: Schedule) => void;
    target: FormTarget | null;
}) {
    const open = target !== null;
    const [session, setSession] = useState({ open, revision: 0, target });
    // Keep the draft through exit, but remount it if the same URL reopens before exit completes.
    if (open !== session.open || (target && target !== session.target)) {
        setSession({
            open,
            revision: open && !session.open ? session.revision + 1 : session.revision,
            target: target ?? session.target,
        });
    }
    const shown = session.target;
    if (!shown) {
        return null;
    }
    return (
        <FormBody
            finalFocus={shown.schedule === null ? addFocus : editFocus}
            key={`${session.revision}:${shown.key}`}
            onClose={onClose}
            onExited={() => {
                if (!open) {
                    setSession({ open: false, revision: 0, target: null });
                }
            }}
            onSave={onSave}
            onStop={onStop}
            open={open}
            target={shown}
        />
    );
}
