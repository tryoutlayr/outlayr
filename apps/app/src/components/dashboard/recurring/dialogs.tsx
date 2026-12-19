import { decimalsFor } from "@outlayr/money/currency";
import { fromWall, wallNoon } from "@outlayr/money/ledger-zone";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Radio, RadioGroup } from "@/components/ui/radio";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { parseAmount } from "@/lib/account-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { money } from "@/lib/ledger";
import { addDays, nextCharges } from "@/lib/recurring";
import type { Candidate, Charge, Schedule } from "@/lib/recurring";
import { resumeCharge } from "@/lib/recurring-writes";
import type { PauseMode, ScheduleDraft } from "@/lib/recurring-writes";
import { cn } from "@/lib/utils";

import { GoalMoneyField } from "../goals/goal-money-field";
import { ScheduleAsk } from "./ask";
import { ConfirmShell, FormShell, usePhoneDialog } from "./dialog-shell";
import { useChargeMoney, useDay, useRepeatText } from "./parts";
import { AccountPick, CategoryPick } from "./picks";
import { DayField } from "./schedule-form";

const PAUSE_MODES = ["next", "until", "open"] as const satisfies readonly PauseMode[];
const UNTIL_STEPS = 3;
const UNTIL_FALLBACK_DAYS = 60;

function Slot({ children, error, label }: { children: ReactNode; error?: ReactNode; label: ReactNode }) {
    return (
        <Field className="min-w-0 gap-1.5" data-invalid={error ? true : undefined}>
            <FieldLabel>{label}</FieldLabel>
            {children}
            {error ? <FieldError>{error}</FieldError> : null}
        </Field>
    );
}

const amountText = (amount: number, currency: string, locale = "en-US") =>
    money(amount, currency, "auto", true, locale);

const roundedAmount = (amount: number, currency: string) =>
    parseAmount(amountText(amount, currency), decimalsFor(currency));

export function PauseDialog({
    onClose,
    onExited,
    open,
    onPause,
    schedule,
}: {
    onClose: () => void;
    onExited: () => void;
    open: boolean;
    onPause: (mode: PauseMode, until: string) => void;
    schedule: Schedule;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const days = useDay();
    const cash = useChargeMoney();
    const [mode, setMode] = useState<PauseMode>("until");
    const [untilInvalid, setUntilInvalid] = useState(false);
    const [until, setUntil] = useState(
        () => nextCharges(schedule, ledger, UNTIL_STEPS).at(-1)?.day ?? addDays(ledger.today, UNTIL_FALLBACK_DAYS)
    );
    const labels = { next: copy.pause.next, open: copy.pause.open, until: copy.pause.until };
    const resumes = resumeCharge(ledger, schedule, mode, until);
    const nextDetail = schedule.next ? days.day(schedule.next.day, ledger.today) : null;
    let resumesText: ReactNode = null;
    if (!untilInvalid && resumes !== null) {
        resumesText = days.day(resumes.day, ledger.today);
    } else if (!untilInvalid && mode !== "until") {
        resumesText = copy.pause.manual;
    }
    const notes: { key: string; text: ReactNode }[] = [];
    const dueCharges = schedule.due;
    const firstDue = dueCharges.at(0);
    const lastDue = dueCharges.at(-1);
    if (firstDue && lastDue) {
        const from = days.day(firstDue.day, ledger.today);
        notes.push({
            key: "due",
            text:
                dueCharges.length === 1
                    ? copy.pause.noteDueOne({ date: from })
                    : copy.pause.noteDueMany({
                          count: String(dueCharges.length),
                          from,
                          to: days.day(lastDue.day, ledger.today),
                      }),
        });
    }
    if (mode === "next" && schedule.next) {
        notes.push({
            key: "skip",
            text: copy.pause.noteSkipOnly({ next: days.day(schedule.next.day, ledger.today) }),
        });
    }
    if (schedule.perMonth > 0) {
        notes.push({ key: "leaves", text: copy.pause.leaves({ amount: cash.plain(schedule.perMonth) }) });
    }
    return (
        <FormShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {copy.actions.cancel}
                    </Button>
                    <Button
                        disabled={mode === "until" && (resumes === null || untilInvalid)}
                        onClick={() => {
                            if (mode !== "until" || !untilInvalid) {
                                onPause(mode, until);
                            }
                        }}
                        type="button"
                        variant="default"
                    >
                        {copy.actions.pause}
                    </Button>
                </>
            }
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={copy.pause.title({ name: schedule.name })}
        >
            <RadioGroup
                aria-label={copy.pause.title({ name: schedule.name }).value}
                className="gap-0"
                onValueChange={(next) => {
                    const picked = PAUSE_MODES.find((each) => each === next);
                    if (picked) {
                        setUntilInvalid(false);
                        setMode(picked);
                    }
                }}
                value={mode}
            >
                {PAUSE_MODES.map((each) => {
                    const disabled = each === "next" && schedule.next === null;
                    return (
                        <label
                            className={cn(
                                "text-app-body flex min-h-11 items-center gap-2.5 border-b px-0.5 font-medium transition-colors",
                                disabled ? "cursor-default opacity-50" : "cursor-pointer",
                                !disabled && mode !== each ? "hover:bg-app-hover/40" : ""
                            )}
                            key={each}
                        >
                            <Radio disabled={disabled} value={each} />
                            <span className="me-auto">{labels[each]}</span>
                            {each === "next" && nextDetail ? (
                                <span className="dash-figure text-muted-foreground text-app-label">{nextDetail}</span>
                            ) : null}
                        </label>
                    );
                })}
            </RadioGroup>
            {mode === "until" ? (
                <Field className="gap-1.5" data-invalid={untilInvalid ? true : undefined}>
                    <FieldLabel>{copy.fields.resumeOnOrAfter}</FieldLabel>
                    <DayField
                        invalid={untilInvalid}
                        label={copy.fields.resumeOnOrAfter.value}
                        onChange={setUntil}
                        onInvalid={setUntilInvalid}
                        value={until}
                    />
                    {untilInvalid ? <FieldError>{copy.form.errors.date}</FieldError> : null}
                </Field>
            ) : null}
            {resumesText === null ? null : (
                <div className="flex min-h-9.5 items-center justify-between gap-3 border-b">
                    <span className="text-muted-foreground text-app-label">{copy.fields.resumes}</span>
                    <span className="dash-figure text-app-label">{resumesText}</span>
                </div>
            )}
            {notes.length === 0 ? null : (
                <div className="flex flex-col gap-1">
                    {notes.map((note) => (
                        <p className="text-muted-foreground text-app-label" key={note.key}>
                            {note.text}
                        </p>
                    ))}
                </div>
            )}
        </FormShell>
    );
}

export interface LogOverride {
    accountId: string | null;
    amount: number;
    date: number;
}

export function LogDialog({
    charge,
    onClose,
    onExited,
    open,
    onLog,
    onSkip,
    schedule,
}: {
    charge: Charge;
    onClose: () => void;
    onExited: () => void;
    open: boolean;
    onLog: (override: LogOverride) => void;
    onSkip: (schedule: Schedule) => void;
    schedule: Schedule;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const days = useDay();
    const numberLocale = useNumberLocale();
    const phone = usePhoneDialog();
    const [asking, setAsking] = useState(false);
    const currency = schedule.seed.currency ?? ledger.currency;
    const [day, setDay] = useState(charge.day);
    const [dayInvalid, setDayInvalid] = useState(false);
    const [accountId, setAccountId] = useState(schedule.seed.accountId);
    const [amount, setAmount] = useState<number | null>(() => roundedAmount(schedule.seed.amount, currency));
    const amountDraft = useAmountDraft();
    const valid = amount !== null && amount > 0 && !amountDraft.pending;
    let amountError: ReactNode = null;
    if (amountDraft.pending) {
        amountError = copy.form.errors.amountRequired;
    } else if (amount === null || amount <= 0) {
        amountError = copy.form.errors.amount({ zero: amountText(0, currency, numberLocale) });
    }
    const line =
        charge.day === ledger.today
            ? copy.log.dueToday({ date: days.day(charge.day, ledger.today) })
            : copy.log.dueOn({ date: days.day(charge.day, ledger.today) });
    const skipLabel =
        schedule.due.length > 1 ? copy.log.skipAll({ count: String(schedule.due.length) }) : copy.log.skip;
    const skipButton = (
        <Button onClick={() => setAsking(true)} type="button" variant="outline">
            {skipLabel}
        </Button>
    );
    return (
        <>
            <FormShell
                footer={
                    <>
                        <Button onClick={onClose} type="button" variant="outline">
                            {copy.actions.cancel}
                        </Button>
                        <Button
                            disabled={!valid || dayInvalid}
                            onClick={() => {
                                if (amount !== null && !dayInvalid) {
                                    onLog({ accountId, amount, date: fromWall(wallNoon(day), ledger.offsetAt) });
                                }
                            }}
                            type="button"
                            variant="default"
                        >
                            {copy.actions.logIt}
                        </Button>
                    </>
                }
                footerLead={phone ? undefined : skipButton}
                onClose={onClose}
                onExited={onExited}
                open={open}
                title={copy.log.title({ name: schedule.name })}
            >
                <p className="text-muted-foreground text-app-body">{line}</p>
                <GoalMoneyField
                    requiredMessage={copy.form.errors.amountRequired}
                    amount={amount}
                    currency={currency}
                    error={amountError}
                    invalid={!valid}
                    label={copy.fields.amount}
                    onDraft={amountDraft.report}
                    onAmount={setAmount}
                />
                <div className="grid grid-cols-2 gap-3.5">
                    <Slot error={dayInvalid ? copy.form.errors.date : null} label={copy.fields.paidOn}>
                        <DayField
                            invalid={dayInvalid}
                            label={copy.fields.paidOn.value}
                            onChange={setDay}
                            onInvalid={setDayInvalid}
                            value={day}
                        />
                    </Slot>
                    <Slot label={copy.fields.account}>
                        <AccountPick onPick={setAccountId} value={accountId} />
                    </Slot>
                </div>
                {phone ? (
                    <Button className="h-11 w-full" onClick={() => setAsking(true)} type="button" variant="outline">
                        {skipLabel}
                    </Button>
                ) : null}
            </FormShell>
            {/* Nested, so Cancel and Escape land back on this form with its draft. */}
            <ScheduleAsk
                kind="skip"
                onApprove={onSkip}
                onClose={() => setAsking(false)}
                open={asking}
                schedule={schedule}
            />
        </>
    );
}

export function DeleteDialog({
    entries,
    onClose,
    onExited,
    open,
    onDelete,
    schedule,
}: {
    entries: readonly string[];
    onClose: () => void;
    onExited: () => void;
    open: boolean;
    onDelete: (alsoEntries: boolean) => void;
    schedule: Schedule;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const checkId = useId();
    const [also, setAlso] = useState(false);
    const count = entries.length;
    const footer = (
        <>
            <Button onClick={onClose} type="button" variant="outline">
                {copy.actions.cancel}
            </Button>
            <Button onClick={() => onDelete(also)} type="button" variant="destructive">
                {copy.actions.delete}
            </Button>
        </>
    );
    const title = copy.remove.title({ name: schedule.name });
    if (count === 0) {
        return (
            <ConfirmShell footer={footer} onClose={onClose} onExited={onExited} open={open} title={title}>
                <span className="block">{copy.remove.bodyNoHistory}</span>
            </ConfirmShell>
        );
    }
    return (
        <FormShell footer={footer} onClose={onClose} onExited={onExited} open={open} title={title}>
            <p className="text-app-body text-app-ink">{copy.remove.bodyKeep}</p>
            <div className="flex items-center gap-2.5">
                <Checkbox checked={also} id={checkId} onCheckedChange={setAlso} />
                <label className="text-app-body text-app-ink cursor-pointer select-none" htmlFor={checkId}>
                    {count === 1 ? copy.remove.alsoOne : copy.remove.alsoMany({ count: String(count) })}
                </label>
            </div>
            {also ? <p className="text-muted-foreground text-app-label">{copy.remove.includedNote}</p> : null}
        </FormShell>
    );
}

const REPEATS = [
    { every: 1, type: RECURRING_TYPE.daily },
    { every: 1, type: RECURRING_TYPE.weekly },
    { every: 2, type: RECURRING_TYPE.weekly },
    { every: 1, type: RECURRING_TYPE.monthly },
    { every: 3, type: RECURRING_TYPE.monthly },
    { every: 1, type: RECURRING_TYPE.yearly },
] as const;

const repeatKey = (type: number, every: number) => `${type}:${every}`;

export function ConfirmDialog({
    candidate,
    onClose,
    onExited,
    open,
    onConfirm,
    onDismiss,
}: {
    candidate: Candidate;
    onClose: () => void;
    onExited: () => void;
    open: boolean;
    onConfirm: (linkPast: boolean, changed: ScheduleDraft | null) => void;
    onDismiss: () => void;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const days = useDay();
    const numberLocale = useNumberLocale();
    const repeat = useRepeatText();
    const phone = usePhoneDialog();
    const original = roundedAmount(candidate.amount, candidate.currency);
    const cadenceAtFirst = repeatKey(candidate.type, candidate.every);
    const [amount, setAmount] = useState<number | null>(original);
    const [cadence, setCadence] = useState(cadenceAtFirst);
    const [day, setDay] = useState(candidate.next.day);
    const [dayInvalid, setDayInvalid] = useState(false);
    const [accountId, setAccountId] = useState(candidate.accountId);
    const [categoryId, setCategoryId] = useState(candidate.categoryId);
    const [link, setLink] = useState(true);
    const switchId = useId();
    const amountDraft = useAmountDraft();
    const amountInvalid = amount === null || amount <= 0 || amountDraft.pending;
    let amountError: ReactNode = null;
    if (amountDraft.pending) {
        amountError = copy.form.errors.amountRequired;
    } else if (amount === null || amount <= 0) {
        amountError = copy.form.errors.amount({ zero: amountText(0, candidate.currency, numberLocale) });
    }
    const valid = amount !== null && amount > 0 && categoryId !== null && !dayInvalid && !amountDraft.pending;
    const past = candidate.entries.toSorted((a, b) => a.at - b.at);
    const first = past.at(0);
    const last = past.at(-1);
    const known = REPEATS.some((each) => repeatKey(each.type, each.every) === cadenceAtFirst);
    const repeats = known ? [...REPEATS] : [...REPEATS, { every: candidate.every, type: candidate.type }];
    const picked = repeats.find((each) => repeatKey(each.type, each.every) === cadence);
    const repeatItems = repeats.map((each) => ({
        label: repeat.short(each.type, each.every),
        value: repeatKey(each.type, each.every),
    }));
    const changed =
        amount !== original ||
        day !== candidate.next.day ||
        accountId !== candidate.accountId ||
        categoryId !== candidate.categoryId ||
        cadence !== cadenceAtFirst;
    let linkTitle: ReactNode = null;
    let linkRange: ReactNode = null;
    if (first && last) {
        linkTitle = past.length === 1 ? copy.confirm.linkOne : copy.confirm.linkMany({ count: String(past.length) });
        linkRange =
            past.length === 1
                ? days.day(first.day, ledger.today)
                : copy.confirm.range({ from: days.day(first.day, ledger.today), to: days.day(last.day, ledger.today) });
    }
    const dismissButton = (
        <Button onClick={onDismiss} type="button" variant="outline">
            {copy.confirm.notRecurring}
        </Button>
    );
    const confirm = () => {
        const draft: ScheduleDraft | null =
            changed && picked && amount !== null
                ? {
                      accountId,
                      amount,
                      categoryId,
                      currency: candidate.currency,
                      date: fromWall(wallNoon(day), ledger.offsetAt),
                      details: "",
                      endDate: null,
                      every: picked.every,
                      income: candidate.income,
                      note: candidate.name,
                      type: picked.type,
                  }
                : null;
        onConfirm(link, draft);
    };
    return (
        <FormShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {copy.actions.cancel}
                    </Button>
                    <Button
                        disabled={!valid}
                        onClick={() => {
                            if (valid) {
                                confirm();
                            }
                        }}
                        type="button"
                        variant="default"
                    >
                        {copy.confirm.confirm}
                    </Button>
                </>
            }
            footerLead={phone ? undefined : dismissButton}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={copy.confirm.title({ name: candidate.name })}
        >
            <GoalMoneyField
                requiredMessage={copy.form.errors.amountRequired}
                amount={amount}
                currency={candidate.currency}
                error={amountError}
                invalid={amountInvalid}
                label={copy.fields.amount}
                onDraft={amountDraft.report}
                onAmount={setAmount}
            />
            <div className="grid grid-cols-2 gap-3.5">
                <Slot label={copy.fields.account}>
                    <AccountPick onPick={setAccountId} value={accountId} />
                </Slot>
                <Slot error={categoryId === null ? copy.form.errors.category : null} label={copy.fields.category}>
                    <CategoryPick
                        income={candidate.income}
                        invalid={categoryId === null}
                        onPick={setCategoryId}
                        value={categoryId}
                    />
                </Slot>
            </div>
            <div className="grid grid-cols-2 gap-3.5">
                <Slot label={copy.fields.repeats}>
                    <Select
                        items={repeatItems}
                        onValueChange={(next) => {
                            if (next !== null) {
                                setCadence(next);
                            }
                        }}
                        value={cadence}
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
                <Slot error={dayInvalid ? copy.form.errors.date : null} label={copy.fields.nextDate}>
                    <DayField
                        invalid={dayInvalid}
                        label={copy.fields.nextDate.value}
                        onChange={setDay}
                        onInvalid={setDayInvalid}
                        value={day}
                    />
                </Slot>
            </div>
            {past.length > 0 ? (
                <div className="flex items-start justify-between gap-4">
                    <span className="flex min-w-0 flex-col gap-1" id={switchId}>
                        <span className="text-app-body text-app-ink">{linkTitle}</span>
                        <span className="text-muted-foreground text-app-label">{linkRange}</span>
                    </span>
                    <Switch aria-labelledby={switchId} checked={link} onCheckedChange={setLink} />
                </div>
            ) : null}
            {phone ? (
                <Button className="h-11 w-full" onClick={onDismiss} type="button" variant="outline">
                    {copy.confirm.notRecurring}
                </Button>
            ) : null}
        </FormShell>
    );
}
