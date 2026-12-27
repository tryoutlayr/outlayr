import {
    aboveTypical,
    editorMonths,
    firstShortRun,
    isShort,
    monthKeyParts,
    overPlan,
    projectYear,
    withPlannedMonths,
} from "@outlayr/money/year-plan";
import type { EditorMonth, MonthKey, MonthProjection } from "@outlayr/money/year-plan";
import { useTimers } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { ChartHighlight, ChartSpan } from "@/components/ui/chart-motion";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { plannedMonths } from "@/lib/budget-writes";
import { readCurrencyAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { ledgerBooks } from "@/lib/ledger-db";
import { cn } from "@/lib/utils";

import { useMoney } from "./bud";
import { MoneyInput } from "./dialogs/money-input";
import { BudgetShell, usePhoneDialog } from "./dialogs/shell";
import type { BudgetFlow } from "./flow-context";
import { planStep, trimPlan, useYearPlan } from "./plan-model";
import type { PlanCategoryMeta, YearPlan } from "./plan-model";
import { usePlanMonths, usePlanName } from "./plan-parts";

const AXIS_HEADROOM = 1.25;
const TYPICAL_HEADROOM = 1.5;
const TRIM_FLOOR = 0.4;

type PlanFlow = Extract<BudgetFlow, { kind: "plan" }>;
type TrimFlow = Extract<BudgetFlow, { kind: "trim" }>;

const yearOf = (key: MonthKey) => monthKeyParts(key).year;

function useDialogCopy() {
    return useIntlayer("dashboard-budget-dialogs");
}

type DialogCopy = ReturnType<typeof useDialogCopy>;
type MoneyFormat = ReturnType<typeof useMoney>;
type MonthNames = ReturnType<typeof usePlanMonths>;

interface CopiedMonths {
    firstTo: MonthKey;
    from: MonthKey;
    lastTo: MonthKey;
}

function statusText(
    same: boolean,
    copied: CopiedMonths | null,
    locked: readonly EditorMonth[],
    editableCount: number,
    months: MonthNames,
    copy: DialogCopy
) {
    if (same) {
        return copy.plan.linkedMonths({ count: editableCount });
    }
    if (copied) {
        const to =
            copied.firstTo === copied.lastTo
                ? months.short(copied.firstTo)
                : `${months.short(copied.firstTo)} - ${months.short(copied.lastTo)}`;
        return copy.plan.copiedMonths({ from: months.short(copied.from), to });
    }
    const [first] = locked;
    const last = locked.at(-1);
    if (first && last) {
        return copy.plan.lockedMonths({ from: months.short(first.key), to: months.short(last.key) });
    }
    return copy.plan.editableMonths({ count: editableCount });
}

function typicalText(
    typical: number | null,
    locked: readonly EditorMonth[],
    months: MonthNames,
    copy: DialogCopy,
    money: MoneyFormat
) {
    if (typical === null) {
        return null;
    }
    const [first] = locked;
    const last = locked.at(-1);
    if (first && last) {
        return copy.plan.typicalRange({
            amount: money(typical),
            from: months.short(first.key),
            to: months.short(last.key),
        });
    }
    return copy.plan.typicalValue({ amount: money(typical) });
}

function valueLineText(
    same: boolean,
    copied: boolean,
    editableCount: number,
    selected: MonthKey | null,
    selectedAhead: boolean,
    income: boolean,
    months: MonthNames,
    copy: DialogCopy
) {
    if (same) {
        return copy.plan.eachMonth;
    }
    if (copied) {
        return copy.plan.independentMonths({ count: editableCount });
    }
    if (selected !== null) {
        if (selectedAhead) {
            return copy.plan.monthPlan({ month: months.month(selected) });
        }
        if (income) {
            return copy.plan.monthReceived({ month: months.month(selected) });
        }
        return copy.plan.monthSpent({ month: months.month(selected) });
    }
    return null;
}

function valueAmountOf(
    same: boolean,
    copied: boolean,
    selectedAhead: boolean,
    selected: MonthKey | null,
    values: ReadonlyMap<MonthKey, number>,
    actual: number
) {
    if (same || copied || selectedAhead) {
        return selected === null ? 0 : (values.get(selected) ?? 0);
    }
    return actual;
}

function appliesToOf(editable: readonly EditorMonth[], months: MonthNames, year: number) {
    const [rangeStart] = editable;
    const rangeEnd = editable.at(-1);
    if (rangeStart && rangeEnd) {
        return `${months.short(rangeStart.key)} - ${months.short(rangeEnd.key)} ${year}`;
    }
    return "";
}

function PlanNotes({
    copied,
    copy,
    editableCount,
    high,
    left,
    money,
    months,
    over,
    same,
    selected,
    shortBy,
}: {
    copied: boolean;
    copy: DialogCopy;
    editableCount: number;
    high: { by: number; key: MonthKey } | null;
    left: number | null;
    money: MoneyFormat;
    months: MonthNames;
    over: { by: number; key: MonthKey } | null;
    same: boolean;
    selected: MonthKey;
    shortBy: number | null;
}) {
    if (same) {
        return <span className="text-app-label text-app-ink">{copy.plan.allChange({ count: editableCount })}</span>;
    }
    if (copied) {
        return <span className="text-app-label text-app-ink">{copy.plan.copiedNote}</span>;
    }
    let highLine: ReactNode = null;
    if (high) {
        highLine = (
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-app-label text-app-ink">
                    {copy.plan.aboveTypical({ amount: money(high.by) })}
                </span>
                {shortBy === null ? null : (
                    <span className="text-app-danger-text text-app-label">
                        {copy.plan.shortBy({ amount: money(shortBy) })}
                    </span>
                )}
            </div>
        );
    } else if (shortBy !== null) {
        highLine = (
            <span className="text-app-danger-text text-app-label">
                {copy.plan.monthShortBy({ amount: money(shortBy), month: months.month(selected) })}
            </span>
        );
    }
    return (
        <>
            {highLine}
            {over ? (
                <span className="text-app-danger-text text-app-label">
                    {copy.plan.overPlan({ amount: money(over.by), month: months.month(over.key) })}
                </span>
            ) : null}
            {left !== null && shortBy === null ? (
                <span className="text-app-label text-app-ink">
                    {copy.plan.monthLeft({ amount: money(left), month: months.month(selected) })}
                </span>
            ) : null}
        </>
    );
}

function PairRow({ label, value, tone = "text-app-ink" }: { label: ReactNode; value: ReactNode; tone?: string }) {
    return (
        <div className="text-app-label flex items-baseline justify-between gap-3">
            <span className="text-app-ink min-w-0 [overflow-wrap:anywhere]">{label}</span>
            <span className={cn("dash-figure text-app-body shrink-0 font-medium tabular-nums", tone)}>{value}</span>
        </div>
    );
}

interface ChartMonth extends EditorMonth {
    value: number;
}

function PlanChart({
    axisTop,
    color,
    label,
    months,
    onPick,
    onDrag,
    selected,
    typical,
}: {
    axisTop: number;
    color: string;
    label: string;
    months: readonly ChartMonth[];
    onPick: (key: MonthKey) => void;
    onDrag: (key: MonthKey, value: number) => void;
    selected: MonthKey | null;
    typical: number | null;
}) {
    const names = usePlanMonths();
    const top = Math.max(axisTop, 1);
    const step = planStep(top);
    const pressY = useRef<number | null>(null);
    const typicalPct = typical !== null && typical > 0 ? Math.min((typical / top) * 100, 100) : null;
    return (
        <fieldset aria-label={label} className="relative m-0 w-full min-w-0 border-0 p-0">
            <div className="relative flex h-[84px] items-end gap-1 pt-2">
                <ChartHighlight active={selected} className="bg-app-ink z-10 rounded-full" layout={months} />
                {typicalPct === null ? null : (
                    <ChartSpan
                        aria-hidden
                        className="border-muted-foreground pointer-events-none absolute inset-x-0 border-t border-dashed"
                        dimension="bottom"
                        value={typicalPct}
                    />
                )}
                {months.map((month) => {
                    const active = month.key === selected;
                    const fill = active && !month.locked ? color : "var(--color-app-muted)";
                    const height = Math.max(0, Math.min(month.value, top) / top) * 100;
                    return (
                        <button
                            aria-label={names.long(month.key)}
                            aria-pressed={active}
                            className="group focus-visible:ring-app-tint/70 flex h-full flex-1 touch-none items-end justify-center rounded-sm border-0 bg-transparent p-0 outline-none focus-visible:ring-2 disabled:cursor-default"
                            disabled={month.locked}
                            key={month.key}
                            onClick={() => onPick(month.key)}
                            onPointerDown={(event) => {
                                if (event.isPrimary && event.button === 0) {
                                    pressY.current = event.clientY;
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                    onPick(month.key);
                                }
                            }}
                            onPointerMove={(event) => {
                                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                                    return;
                                }
                                if (pressY.current !== null && Math.abs(event.clientY - pressY.current) < 3) {
                                    return;
                                }
                                pressY.current = null;
                                const { bottom, height: plot } = event.currentTarget.getBoundingClientRect();
                                const steps = Math.round((((bottom - event.clientY) / plot) * top) / step);
                                onDrag(month.key, Math.min(Math.floor(top / step), Math.max(0, steps)) * step);
                            }}
                            type="button"
                        >
                            <span className="relative flex h-full w-full items-end justify-center">
                                <ChartSpan
                                    className="block w-[56%] rounded-t-xs"
                                    dimension="height"
                                    style={{ background: fill }}
                                    value={height}
                                />
                                {active ? (
                                    <span
                                        aria-hidden
                                        className="absolute left-1/2 size-2.5 -translate-x-1/2"
                                        data-chart-active=""
                                        style={{ bottom: `calc(${height}% - 2px)` }}
                                    />
                                ) : null}
                            </span>
                        </button>
                    );
                })}
            </div>
            <div className="mt-1.5 flex gap-1">
                {months.map((month) => (
                    <span
                        className={cn(
                            "text-app-caption min-w-0 flex-1 text-center font-mono [overflow-wrap:anywhere]",
                            month.key === selected ? "text-app-ink font-medium" : "text-muted-foreground"
                        )}
                        key={month.key}
                    >
                        {names.short(month.key)}
                    </span>
                ))}
            </div>
        </fieldset>
    );
}

interface PlanChoice {
    id: string;
    name: string;
}

function PlanCategoryPick({
    choices,
    onPick,
    triggerRef,
    value,
}: {
    choices: readonly PlanChoice[];
    onPick: (id: string) => void;
    triggerRef?: RefObject<HTMLButtonElement | null>;
    value: string | null;
}) {
    const planCopy = useIntlayer("dashboard-budgets-plan").dialog;
    const copy = useIntlayer("dashboard-budget-dialogs");
    return (
        <Field className="gap-1.5">
            <FieldLabel>{planCopy.category}</FieldLabel>
            <Select
                items={choices.map((choice) => ({ label: choice.name, value: choice.id }))}
                onValueChange={(next) => {
                    if (next !== null) {
                        onPick(next);
                    }
                }}
                value={value}
            >
                <SelectTrigger aria-label={planCopy.category.value} ref={triggerRef}>
                    <SelectValue placeholder={copy.chooseCategory.value} />
                </SelectTrigger>
                <SelectContent>
                    {choices.map((choice) => (
                        <SelectItem key={choice.id} value={choice.id}>
                            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">{choice.name}</span>
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    );
}

const plannedOf = (month: MonthProjection | undefined, categoryId: string) =>
    month?.categories.find((entry) => entry.categoryId === categoryId)?.planned ?? 0;

function monthYearOf(months: ReturnType<typeof usePlanMonths>, key: MonthKey) {
    return `${months.short(key)} ${monthKeyParts(key).year}`;
}

function usePlanEditorState({
    flow,
    meta,
    onClose,
    plan,
}: {
    flow: PlanFlow;
    meta: PlanCategoryMeta;
    onClose: () => void;
    plan: YearPlan;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const planCopy = useIntlayer("dashboard-budgets-plan").dialog;
    const copy = useDialogCopy();
    const locale = useNumberLocale();
    const money = useMoney();
    const months = usePlanMonths();
    const planName = usePlanName();
    const { input, projection } = plan;
    const { year } = projection;
    const categoryId = meta.id;
    const opened = editorMonths(projection, categoryId);
    const editable = opened.filter((month) => !month.locked);
    const locked = opened.filter((month) => month.locked);
    const typical = projection.typical.get(categoryId) ?? null;
    const [values, setValues] = useState(() => new Map(opened.map((month) => [month.key, month.value])));
    const [selected, setSelected] = useState<MonthKey | null>(
        () => (editable.find((month) => month.key >= flow.month) ?? editable[0])?.key ?? null
    );
    const [typed, setTyped] = useState<number | null>(() => (selected === null ? null : (values.get(selected) ?? 0)));
    const [drafts, setDrafts] = useState(() => new Map<MonthKey, string | null>());
    const [replaceKey, setReplaceKey] = useState(0);
    const [same, setSame] = useState(false);
    const [copied, setCopied] = useState<CopiedMonths | null>(null);
    const amountDraft = useAmountDraft();
    const amountRef = useRef<HTMLInputElement>(null);
    const timers = useTimers();
    const [axisTop] = useState(() =>
        Math.max(
            10,
            ...opened.map((month) => Math.max(month.value, month.planned) * AXIS_HEADROOM),
            (typical ?? 0) * TYPICAL_HEADROOM
        )
    );
    const current: ChartMonth[] = opened.map((month) => ({
        ...month,
        value: values.get(month.key) ?? month.value,
    }));
    const write = (key: MonthKey, value: number) =>
        setValues((last) => {
            const next = new Map(last);
            for (const month of same ? editable : editable.filter((each) => each.key === key)) {
                next.set(month.key, value);
            }
            return next;
        });
    const pick = (key: MonthKey) => {
        setSelected(key);
        setTyped(values.get(key) ?? 0);
    };
    const changed = new Map<MonthKey, number>();
    for (const month of editable) {
        const value = values.get(month.key) ?? month.value;
        if (value !== month.value || month.source !== "plan") {
            changed.set(month.key, value);
        }
    }
    const after = projectYear(withPlannedMonths(input, categoryId, changed));
    const high = aboveTypical(current, typical);
    const over = overPlan(opened);
    const selectedIndex = selected === null ? -1 : editable.findIndex((month) => month.key === selected);
    const canCopy = selectedIndex !== -1 && selectedIndex < editable.length - 1;
    const copyForward = () => {
        if (selected === null) {
            return;
        }
        const value = values.get(selected) ?? 0;
        const rest = editable.slice(selectedIndex + 1);
        if (rest.length === 0) {
            return;
        }
        setValues((last) => {
            const next = new Map(last);
            for (const month of editable.slice(selectedIndex)) {
                next.set(month.key, value);
            }
            return next;
        });
        // The copied months take this value, so a half-typed figure saved on one must not come back over it.
        setDrafts((last) => {
            const next = new Map(last);
            for (const month of rest) {
                next.set(month.key, null);
            }
            return next;
        });
        const [firstTo] = rest;
        const lastTo = rest.at(-1);
        if (firstTo && lastTo) {
            setCopied({ firstTo: firstTo.key, from: selected, lastTo: lastTo.key });
        }
    };
    const firstPending = () =>
        editable.find((month) => {
            const text = drafts.get(month.key) ?? null;
            return text !== null && readCurrencyAmount(text, ledger.currency, locale)?.publish === false;
        });
    const refuse = () => {
        const pending = firstPending();
        if (pending !== undefined && pending.key !== selected) {
            pick(pending.key);
        }
        // Removing the focused field sends focus to the dialog popup on the next frame, so focus a frame later.
        timers.frame(() => timers.frame(() => amountRef.current?.focus()));
    };
    const save = () => {
        if (firstPending() !== undefined || amountDraft.held.current) {
            refuse();
            return;
        }
        onClose();
        if (changed.size === 0) {
            return;
        }
        const rows = plannedMonths(ledgerBooks(db), categoryId, ledger.currency, changed, Date.now());
        void committer.commit(rows, { failed: planCopy.failed.value, saved: planCopy.saved.value });
    };
    const selectedProjection =
        selected === null ? undefined : projection.months.find((month) => month.key === selected);
    const selectedAhead = selectedProjection?.status === "ahead";
    const actualOf = selectedProjection?.categories.find((entry) => entry.categoryId === categoryId)?.actual ?? 0;
    const valueLine = valueLineText(
        same,
        copied !== null,
        editable.length,
        selected,
        selectedAhead,
        meta.income,
        months,
        copy
    );
    const valueAmount = valueAmountOf(same, copied !== null, selectedAhead, selected, values, actualOf);
    const afterMonth = selected === null ? undefined : after.months.find((month) => month.key === selected);
    const selectedLeft = afterMonth?.left ?? 0;
    const shortBy = selectedLeft < -0.5 ? -selectedLeft : null;
    const left = selectedLeft > 0.5 ? selectedLeft : null;
    const toggleSame = (next: boolean) => {
        setSame(next);
        setCopied(null);
        if (next && selected !== null) {
            const value = values.get(selected) ?? 0;
            setValues((last) => new Map([...last, ...editable.map((month) => [month.key, value] as const)]));
            // Every other month takes this value, so its half-typed figure must not come back over it.
            setDrafts(
                (last) => new Map([...last].map(([key, text]) => [key, key === selected ? text : null] as const))
            );
        }
    };
    return {
        amountDraft,
        amountRef,
        appliesTo: appliesToOf(editable, months, year),
        axisTop,
        canCopy,
        copied: copied !== null,
        copy,
        copyForward,
        current,
        editableCount: editable.length,
        high,
        left,
        months,
        money,
        initialDraft: selected === null ? null : (drafts.get(selected) ?? null),
        replaceKey,
        onDrag: (key: MonthKey, value: number) => {
            write(key, value);
            setTyped(value);
            setDrafts((last) => (same ? new Map() : new Map(last).set(key, null)));
            setReplaceKey((last) => last + 1);
            setCopied(null);
        },
        onDraftText: (text: string | null) => {
            if (selected !== null) {
                setDrafts((last) => new Map(last).set(selected, text));
            }
        },
        onTyped: (next: number | null) => {
            setTyped(next);
            if (selected !== null) {
                write(selected, next ?? 0);
            }
        },
        over,
        pick,
        planCopy,
        planName,
        refuse,
        same,
        save,
        selected,
        shortBy,
        statusLeft: statusText(same, copied, locked, editable.length, months, copy),
        title: copy.plan.editorTitle({ name: planName(meta), year }),
        toggleSame,
        typed,
        typical,
        typicalNode: typicalText(typical, locked, months, copy, money),
        valueAmount,
        valueLine,
        year,
    };
}

function PlanEditor({
    flow,
    meta,
    onClose,
    onExited,
    open,
    plan,
}: {
    flow: PlanFlow;
    meta: PlanCategoryMeta;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    plan: YearPlan;
}) {
    const { ledger } = useDashboard();
    const money = useMoney();
    const formId = useId();
    const phone = usePhoneDialog();
    const {
        amountDraft,
        amountRef,
        appliesTo,
        axisTop,
        canCopy,
        copied,
        copy,
        copyForward,
        current,
        editableCount,
        high,
        left,
        months,
        initialDraft,
        replaceKey,
        onDrag,
        onDraftText,
        onTyped,
        over,
        pick,
        planCopy,
        planName,
        refuse,
        same,
        save,
        selected,
        shortBy,
        statusLeft,
        title,
        toggleSame,
        typed,
        typical,
        typicalNode,
        valueAmount,
        valueLine,
        year,
    } = usePlanEditorState({ flow, meta, onClose, plan });
    const sameLabel = phone ? copy.plan.sameAmount.value : copy.plan.sameEveryMonth.value;
    const sameControl = (
        <span className="text-app-label text-app-ink flex items-center gap-2.5 font-medium">
            <span id={`${formId}-same`}>{sameLabel}</span>
            <Switch
                aria-labelledby={`${formId}-same`}
                checked={same}
                className="data-checked:bg-app-ink"
                onCheckedChange={toggleSame}
            />
        </span>
    );
    return (
        <BudgetShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="secondary">
                        {planCopy.cancel}
                    </Button>
                    <Button form={formId} type="submit" variant="default">
                        {copy.plan.saveYear({ year })}
                    </Button>
                </>
            }
            footerLead={phone ? undefined : sameControl}
            headerExtra={phone ? sameControl : undefined}
            initialFocus={() => amountRef.current}
            onClose={onClose}
            onExited={onExited}
            open={open}
            size="lg"
            title={title}
        >
            <div className="text-app-label flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-muted-foreground">{statusLeft}</span>
                {typicalNode === null ? null : (
                    <span className="dash-figure text-app-label text-app-ink">{typicalNode}</span>
                )}
            </div>
            <form
                className="flex flex-col gap-3.5"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                <PlanChart
                    axisTop={axisTop}
                    color={meta.income ? "var(--color-app-income)" : meta.color}
                    label={planCopy.chart({ name: planName(meta) }).value}
                    months={current}
                    onDrag={onDrag}
                    onPick={pick}
                    selected={selected}
                    typical={typical}
                />
                {selected === null ? null : (
                    <>
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-app-label text-app-ink">{valueLine}</span>
                            <span className="dash-figure text-app-body text-app-ink shrink-0 font-medium tabular-nums">
                                {money(valueAmount)}
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <MoneyInput
                                amount={typed}
                                currency={ledger.currency}
                                error={amountDraft.pending ? copy.amountRequired : undefined}
                                inputRef={amountRef}
                                invalid={amountDraft.pending}
                                initialDraft={initialDraft}
                                replaceKey={replaceKey}
                                key={selected}
                                label={same ? copy.plan.monthlyAmount : months.month(selected)}
                                onDraft={amountDraft.report}
                                onDraftText={onDraftText}
                                onRefused={refuse}
                                onValueChange={onTyped}
                            />
                            <Field className="gap-1.5">
                                <FieldLabel>{same ? copy.plan.appliesTo : planCopy.fill}</FieldLabel>
                                {same ? (
                                    <div className="bg-app-input border-app-rule text-app-body text-app-muted rounded-app-sm h-app-control flex items-center border px-3 font-mono">
                                        {appliesTo}
                                    </div>
                                ) : (
                                    <Button
                                        className="w-full justify-start font-normal"
                                        disabled={!canCopy}
                                        onClick={copyForward}
                                        type="button"
                                        variant="outline"
                                    >
                                        {planCopy.copyForward({ month: months.short(selected) })}
                                    </Button>
                                )}
                            </Field>
                        </div>
                    </>
                )}
            </form>
            {selected === null ? null : (
                <PlanNotes
                    copied={copied}
                    copy={copy}
                    editableCount={editableCount}
                    high={high}
                    left={left}
                    money={money}
                    months={months}
                    over={over}
                    same={same}
                    selected={selected}
                    shortBy={shortBy}
                />
            )}
        </BudgetShell>
    );
}

function PlanAddDialog({
    flow,
    onClose,
    onExited,
    open,
}: {
    flow: PlanFlow;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const planCopy = useIntlayer("dashboard-budgets-plan").dialog;
    const copy = useIntlayer("dashboard-budget-dialogs");
    const months = usePlanMonths();
    const planName = usePlanName();
    const plan = useYearPlan(yearOf(flow.month));
    const categoryRef = useRef<HTMLButtonElement>(null);
    const amountRef = useRef<HTMLInputElement>(null);
    const [categoryId, setCategoryId] = useState<string | null>(null);
    const [typed, setTyped] = useState<number | null>(null);
    const amountDraft = useAmountDraft();
    const choices = [...plan.categories.values()]
        .filter(
            (each) =>
                each.plannable &&
                each.income === flow.income &&
                (plan.input.plans.get(each.id)?.get(flow.month) ?? 0) === 0
        )
        .map((each) => ({ id: each.id, name: planName(each) }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
    const title = flow.income ? copy.plan.addIncome : copy.plan.addSpending;
    const amount = typed ?? 0;
    const openMonth = plan.projection.months.some((month) => month.key === flow.month && month.status !== "closed");
    const ready = openMonth && categoryId !== null && amount > 0 && !amountDraft.pending;
    const submit = () => {
        if (categoryId === null || !ready) {
            return;
        }
        onClose();
        const rows = plannedMonths(
            ledgerBooks(db),
            categoryId,
            ledger.currency,
            new Map([[flow.month, amount]]),
            Date.now()
        );
        void committer.commit(rows, { failed: planCopy.failed.value, saved: planCopy.saved.value });
    };
    return (
        <BudgetShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="secondary">
                        {planCopy.cancel}
                    </Button>
                    <Button disabled={!ready} onClick={submit} type="button" variant="default">
                        {title}
                    </Button>
                </>
            }
            initialFocus={() => categoryRef.current}
            onClose={onClose}
            onExited={onExited}
            open={open}
            size="md"
            title={title}
        >
            <form
                className="flex flex-col gap-3.5"
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    submit();
                }}
            >
                <PlanCategoryPick
                    choices={choices}
                    onPick={setCategoryId}
                    triggerRef={categoryRef}
                    value={categoryId}
                />
                {categoryId === null ? null : (
                    <MoneyInput
                        amount={typed}
                        currency={ledger.currency}
                        error={amountDraft.pending ? copy.amountRequired : undefined}
                        inputRef={amountRef}
                        invalid={amountDraft.pending}
                        label={copy.plan.monthAmount({ month: months.month(flow.month) })}
                        onDraft={amountDraft.report}
                        onValueChange={setTyped}
                    />
                )}
            </form>
        </BudgetShell>
    );
}

function PlanDialog(props: { flow: PlanFlow; onClose: () => void; onExited?: () => void; open: boolean }) {
    const plan = useYearPlan(yearOf(props.flow.month));
    const meta = props.flow.categoryId === null ? undefined : plan.categories.get(props.flow.categoryId);
    if (meta) {
        return (
            <PlanEditor
                flow={props.flow}
                key={meta.id}
                meta={meta}
                onClose={props.onClose}
                onExited={props.onExited}
                open={props.open}
                plan={plan}
            />
        );
    }
    return <PlanAddDialog flow={props.flow} onClose={props.onClose} onExited={props.onExited} open={props.open} />;
}

function TrimNote({
    copy,
    currentActual,
    fixedCount,
    floorApplied,
    invalidIncrease,
    money,
    month,
    pending,
    selectedLeft,
    stillShortBy,
    was,
}: {
    copy: DialogCopy;
    currentActual: number;
    fixedCount: number;
    floorApplied: boolean;
    invalidIncrease: boolean;
    money: MoneyFormat;
    month: string;
    pending: boolean;
    selectedLeft: number;
    stillShortBy: number | null;
    was: number;
}) {
    if (pending) {
        return null;
    }
    if (invalidIncrease) {
        return <span className="text-app-warn text-app-label">{copy.plan.trimEnterLess({ amount: money(was) })}</span>;
    }
    if (fixedCount > 1) {
        return <span className="text-app-label text-app-ink">{copy.plan.closesShortfalls({ count: fixedCount })}</span>;
    }
    if (floorApplied && stillShortBy !== null) {
        return (
            <span className="text-app-danger-text text-app-label">
                {copy.plan.floorStillShort({ amount: money(currentActual), short: money(stillShortBy) })}
            </span>
        );
    }
    if (stillShortBy !== null) {
        return (
            <span className="text-app-danger-text text-app-label">
                {copy.plan.stillShort({ amount: money(stillShortBy) })}
            </span>
        );
    }
    if (selectedLeft > 0.5) {
        return (
            <span className="text-app-label text-app-ink">
                {copy.plan.monthLeft({ amount: money(selectedLeft), month })}
            </span>
        );
    }
    if (selectedLeft < -0.5) {
        return (
            <span className="text-app-danger-text text-app-label">
                {copy.plan.monthShortBy({ amount: money(-selectedLeft), month })}
            </span>
        );
    }
    return null;
}

function TrimDialog({
    flow,
    onClose,
    onExited,
    open,
}: {
    flow: TrimFlow;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const planCopy = useIntlayer("dashboard-budgets-plan").dialog;
    const copy = useIntlayer("dashboard-budget-dialogs");
    const money = useMoney();
    const months = usePlanMonths();
    const planName = usePlanName();
    const formId = useId();
    const plan = useYearPlan(yearOf(flow.month));
    const { input, projection } = plan;
    const { categoryId } = flow;
    const meta = plan.categories.get(categoryId);
    const openMonths = projection.months.filter((month) => month.status !== "closed");
    const fromKey = openMonths[0]?.key ?? flow.month;
    const viewed = openMonths.find((month) => month.key >= flow.month) ?? openMonths[0];
    const viewedKey = viewed?.key ?? fromKey;
    const was = plannedOf(viewed, categoryId);
    const run = firstShortRun(projection);
    const defaultThrough = run && run.to >= viewedKey ? run.to : viewedKey;
    const maxThrough = Math.max(defaultThrough, viewedKey);
    const throughOptions = openMonths.filter((month) => month.key >= fromKey && month.key <= maxThrough);
    const [through, setThrough] = useState<MonthKey>(() => defaultThrough);
    const [typed, setTyped] = useState<number | null>(() => {
        const deficit = Math.max(
            0,
            ...openMonths.filter((month) => month.key <= defaultThrough && isShort(month)).map((month) => -month.left)
        );
        const step = planStep(was);
        // Closing a large gap from one category would suggest zero; a trim someone would accept keeps some of it.
        const floor = Math.floor((was * TRIM_FLOOR) / step) * step;
        return Math.max(floor, Math.floor((was - deficit) / step) * step);
    });
    const amountDraft = useAmountDraft();
    const amountRef = useRef<HTMLInputElement>(null);
    const amount = typed ?? 0;
    const { changes, highest, saves } = trimPlan(openMonths, categoryId, amount, through);
    const after = projectYear(withPlannedMonths(input, categoryId, changes));
    const fixedCount = projection.months.filter((month, index) => {
        const next = after.months[index];
        return isShort(month) && next && !isShort(next);
    }).length;
    const currentMonth = projection.months.find((month) => month.status === "current");
    const currentInRange = currentMonth !== undefined && currentMonth.key >= fromKey && currentMonth.key <= through;
    const currentActual = currentInRange
        ? (currentMonth.categories.find((entry) => entry.categoryId === categoryId)?.actual ?? 0)
        : 0;
    const floorApplied = currentActual > 0 && amount < currentActual;
    const invalidIncrease = typed !== null && highest > 0 && amount >= highest;
    const ready = typed !== null && amount >= 0 && saves > 0 && !amountDraft.pending;
    const afterCurrent = after.months.find((month) => month.status === "current");
    const stillShortBy = afterCurrent && afterCurrent.left < -0.5 ? -afterCurrent.left : null;
    const selectedAfter = after.months.find((month) => month.key === through);
    const selectedLeft = selectedAfter?.left ?? 0;
    const throughMonth = months.month(through);
    const name = planName(meta);
    const save = () => {
        if (amountDraft.held.current || !ready) {
            return;
        }
        onClose();
        const rows = plannedMonths(ledgerBooks(db), categoryId, ledger.currency, changes, Date.now());
        void committer.commit(rows, { failed: planCopy.failed.value, saved: planCopy.saved.value });
    };
    let submitLabel: ReactNode = copy.plan.trimConfirm({ amount: money(amount) });
    if (amountDraft.pending || typed === null) {
        submitLabel = copy.plan.trimShort;
    } else if (ready && floorApplied) {
        submitLabel = copy.plan.saveSaving({ amount: money(saves) });
    }
    const pending = amountDraft.pending || typed === null;
    return (
        <BudgetShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="secondary">
                        {planCopy.cancel}
                    </Button>
                    <Button disabled={!ready} form={formId} type="submit" variant="default">
                        {submitLabel}
                    </Button>
                </>
            }
            initialFocus={() => amountRef.current}
            onClose={onClose}
            onExited={onExited}
            open={open}
            size="md"
            title={copy.plan.trimTitle({ name })}
        >
            <form
                className="flex flex-col gap-3.5"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                {throughOptions.length > 1 ? (
                    <div className="text-app-label flex items-center justify-between gap-3">
                        <span className="text-app-ink">{copy.plan.through}</span>
                        <Select
                            items={throughOptions.map((each) => ({
                                label: monthYearOf(months, each.key),
                                value: String(each.key),
                            }))}
                            onValueChange={(next) => {
                                if (next !== null) {
                                    setThrough(Number(next));
                                }
                            }}
                            value={String(through)}
                        >
                            <SelectTrigger
                                aria-label={copy.plan.through.value}
                                className="h-8 w-auto gap-2 px-2.5 font-mono"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {throughOptions.map((each) => (
                                    <SelectItem key={each.key} value={String(each.key)}>
                                        {monthYearOf(months, each.key)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                ) : (
                    <PairRow
                        label={copy.plan.through}
                        value={<span className="font-mono">{monthYearOf(months, through)}</span>}
                    />
                )}
                <MoneyInput
                    amount={typed}
                    currency={ledger.currency}
                    error={amountDraft.pending ? copy.amountRequired : undefined}
                    inputRef={amountRef}
                    invalid={amountDraft.pending}
                    label={planCopy.trimTo}
                    onDraft={amountDraft.report}
                    onValueChange={setTyped}
                />
                <PairRow label={planCopy.was} value={money(was)} />
                <PairRow label={planCopy.saves} value={pending ? "…" : money(saves)} />
            </form>
            <TrimNote
                copy={copy}
                currentActual={currentActual}
                fixedCount={fixedCount}
                floorApplied={floorApplied}
                invalidIncrease={invalidIncrease}
                money={money}
                month={throughMonth}
                pending={pending}
                selectedLeft={selectedLeft}
                stillShortBy={stillShortBy}
                was={highest}
            />
        </BudgetShell>
    );
}

export function PlanDialogs({
    flow,
    onClose,
    onExited,
    open,
}: {
    flow: BudgetFlow;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    if (flow.kind === "plan") {
        return <PlanDialog flow={flow} onClose={onClose} onExited={onExited} open={open} />;
    }
    if (flow.kind === "trim") {
        return <TrimDialog flow={flow} onClose={onClose} onExited={onExited} open={open} />;
    }
    return null;
}
