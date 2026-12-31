import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { decimalsFor } from "@outlayr/money/currency";
import { blocksNewBudget, FREE_BUDGETS } from "@outlayr/money/free-limits";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { DayField } from "@/components/dashboard/debts/fields";
import { useCategoryName, useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useProLocked } from "@/lib/account-state";
import { createdBudget, deletedBudget, editedBudget, windowAnchorDay } from "@/lib/budget-writes";
import type { Budget, BudgetDraft, MainBudget } from "@/lib/budget-writes";
import { standingAt } from "@/lib/dashboard-series";
import { startOfDay } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { periodKeyOf, periodOf } from "@/lib/dashboard-series-period";
import { ledgerBooks } from "@/lib/ledger-db";
import { viewTransition } from "@/lib/motion";
import { openPaywall } from "@/lib/paywall-trigger";
import { cn } from "@/lib/utils";

import { useMoney } from "./bud";
import { cadenceOf, useWindowNames } from "./cadence";
import type { Cadence } from "./cadence";
import { MoneyInput } from "./dialogs/money-input";
import { BudgetShell, DeleteShell } from "./dialogs/shell";
import type { BudgetFlow } from "./flow-context";
import { budgetOf, budgetsOverview, limitPreview, limitTargets } from "./model";
import type { LimitPreview } from "./model";
import { PlanDialogs } from "./plan-dialogs";

const CADENCES: readonly Cadence[] = ["day", "week", "month", "year"];

interface StoredLimit {
    row: Budget | MainBudget;
    table: "budgets" | "mainBudget";
}

function storedLimit(ledger: Ledger, budgetId: string): StoredLimit | null {
    const budget = ledger.books.budgets.find((row) => row.localId === budgetId && row.deletedAt === null);
    if (budget) {
        return { row: budget, table: "budgets" };
    }
    const main = ledger.books.mainBudget.find((row) => row.localId === budgetId && row.deletedAt === null);
    return main ? { row: main, table: "mainBudget" } : null;
}

function PairRow({ label, value, tone = "text-app-ink" }: { label: ReactNode; value: ReactNode; tone?: string }) {
    return (
        <div className="text-app-label flex items-baseline justify-between gap-3">
            <span className="text-muted-foreground min-w-0 [overflow-wrap:anywhere]">{label}</span>
            <span className={cn("dash-figure text-app-body shrink-0 font-medium tabular-nums", tone)}>{value}</span>
        </div>
    );
}

function CadenceTabs({
    cadence,
    label,
    onCadence,
}: {
    cadence: Cadence;
    label: string;
    onCadence: (next: Cadence) => void;
}) {
    const { columns } = useIntlayer("dashboard-budgets");
    return (
        <SegmentedControl
            aria-label={label}
            className="w-full"
            onValueChange={(picked) => {
                if (picked === "day" || picked === "week" || picked === "month" || picked === "year") {
                    onCadence(picked);
                }
            }}
            value={cadence}
        >
            {CADENCES.map((each) => (
                <SegmentedControlItem className="h-8" key={each} value={each}>
                    {columns.window[each]}
                </SegmentedControlItem>
            ))}
        </SegmentedControl>
    );
}

function PreviewBars({
    amount,
    cadence,
    color,
    draft,
    preview,
}: {
    amount: number;
    cadence: Cadence;
    color: string;
    draft: boolean;
    preview: LimitPreview;
}) {
    const copy = useIntlayer("dashboard-budget-dialogs");
    const money = useMoney();
    const windows = useWindowNames();
    const { typical, current, history, over, closed, daysLeft } = preview;
    const limit = Math.max(amount, 0);
    const top = Math.max(limit, ...history.map((window) => window.spent), 1);
    const typicalLabel =
        typical.from !== null && typical.to !== null
            ? copy.limit.typicalRange({
                  from: windows.bar(typical.from, cadence),
                  to: windows.bar(typical.to, cadence),
              })
            : copy.limit.typicalMonth;
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-muted-foreground text-app-label">{typicalLabel}</span>
                {typical.amount === null ? null : (
                    <span className="dash-figure text-app-body font-medium tabular-nums">{money(typical.amount)}</span>
                )}
            </div>
            <div aria-hidden className="relative flex h-[84px] items-end gap-2 pt-2">
                {history.map((window, index) => (
                    <div className="flex h-full flex-1 items-end justify-center" key={window.from}>
                        <ChartSpan
                            className="block w-[56%] rounded-t-xs"
                            dimension="height"
                            style={{
                                background: index === history.length - 1 ? color : "var(--color-app-strong)",
                            }}
                            value={Math.max(0, (window.spent / top) * 100)}
                        />
                    </div>
                ))}
                {limit > 0 ? (
                    <ChartSpan
                        className="border-app-ink pointer-events-none absolute inset-x-0 border-t border-dashed"
                        dimension="bottom"
                        value={(limit / top) * 100}
                    />
                ) : null}
            </div>
            <div className="flex gap-2">
                {history.map((window) => (
                    <span
                        className="text-muted-foreground text-app-caption min-w-0 flex-1 text-center font-mono [overflow-wrap:anywhere]"
                        key={window.from}
                    >
                        {windows.bar(window.from, cadence)}
                    </span>
                ))}
            </div>
            <PairRow
                label={over === null ? null : copy.limit.overIn({ count: over, total: closed })}
                value={copy.limit.spentAmount({ amount: money(current.spent) })}
            />
            <PreviewFoot
                amount={amount}
                copy={copy}
                daysLeft={daysLeft}
                draft={draft}
                money={money}
                spent={current.spent}
            />
        </div>
    );
}

function PreviewFoot({
    amount,
    copy,
    daysLeft,
    draft,
    money,
    spent,
}: {
    amount: number;
    copy: DialogCopy;
    daysLeft: number;
    draft: boolean;
    money: MoneyFormat;
    spent: number;
}) {
    if (!draft) {
        return null;
    }
    return spent > amount ? (
        <span className="text-app-danger-text text-app-label">
            {copy.limit.spentOver({ spent: money(spent), over: money(spent - amount) })}
        </span>
    ) : (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="dash-figure text-app-body font-medium tabular-nums">
                {copy.limit.leftAmount({ amount: money(Math.max(0, amount - spent)) })}
            </span>
            {daysLeft > 0 ? (
                <span className="dash-figure text-app-body font-medium tabular-nums">
                    {copy.limit.perDay({ amount: money((amount - spent) / daysLeft) })}
                </span>
            ) : null}
        </div>
    );
}

function compactRange(a: string, b: string) {
    const first = a.split(" ")[0] ?? "";
    if (first !== "" && b.startsWith(`${first} `)) {
        return `${a} - ${b.slice(first.length + 1)}`;
    }
    return `${a} - ${b}`;
}

function useThisWindow() {
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    const date = useDateFormat();
    return (cadence: Cadence, from: string, to: string) => {
        const label = {
            day: copy.thisDay.value,
            month: copy.thisMonth.value,
            week: copy.thisWeek.value,
            year: copy.thisYear.value,
        }[cadence];
        let range = date.day(from);
        if (cadence === "week" || cadence === "month") {
            range = compactRange(date.day(from), date.day(to));
        } else if (cadence === "year") {
            range = from.slice(0, 4);
        }
        return { label, range };
    };
}

function EditNotes({
    categoryId,
    comparable,
    draft,
    preview,
    stored,
    storedDay,
}: {
    categoryId: string | null;
    comparable: boolean;
    draft: BudgetDraft;
    preview: LimitPreview;
    stored: StoredLimit;
    storedDay: string | null;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    const money = useMoney();
    const thisWindow = useThisWindow();
    const { amount, rollover } = draft;
    const { current } = preview;
    const over = comparable && amount > 0 && current.spent > amount;
    const windowChanged = draft.startDay !== storedDay || draft.type !== stored.row.type;
    const rolloverChanged = rollover !== stored.row.rollover;
    const anchor = draft.startDay ?? windowAnchorDay(ledger.today, draft.type, ledger);
    const synthetic = {
        amount: Math.abs(amount),
        amountUsd: null,
        currency: ledger.currency,
        dateCreated: null,
        rollover,
        startDate: startOfDay(ledger, anchor),
        type: draft.type,
    };
    const newEffective = standingAt(ledger, synthetic, categoryId, ledger.now).effectiveLimit;
    const oldEffective = standingAt(ledger, stored.row, categoryId, ledger.now).effectiveLimit;
    const effectiveChanged = Math.abs(newEffective - oldEffective) > 0.005;
    if (over) {
        return (
            <span className="text-app-danger-text text-app-label">
                {copy.spentOver({ spent: money(current.spent), over: money(current.spent - amount) })}
            </span>
        );
    }
    if (windowChanged) {
        const window = thisWindow(cadenceOf(draft.type), current.from, current.to);
        return <PairRow label={window.label} value={<span className="font-mono">{window.range}</span>} />;
    }
    if (comparable && (rolloverChanged || effectiveChanged)) {
        return <PairRow label={copy.newEffectiveLimit} value={money(newEffective)} />;
    }
    return null;
}

interface Choice {
    id: string;
    name: string;
    spent: number;
    taken: boolean;
}

/** Every target a new limit could take, with what the running month already booked against it. */
function scannedChoices(ledger: Ledger) {
    const overview = budgetsOverview(ledger, monthNow(ledger));
    const spent = new Map(overview.open.map((line) => [line.categoryId, line.spent]));
    return [...limitTargets(ledger).values()].map((target) => ({
        spent: spent.get(target.id) ?? 0,
        taken: budgetOf(ledger, target.id) !== null,
        target,
    }));
}

function useChoices(): readonly Choice[] {
    const { ledger } = useDashboard();
    const categoryName = useCategoryName();
    return scannedChoices(ledger)
        .map(({ spent, taken, target }) => ({
            id: target.id,
            name: categoryName(target),
            spent,
            taken,
        }))
        .toSorted((a, b) => Number(a.taken) - Number(b.taken) || b.spent - a.spent || a.name.localeCompare(b.name));
}

function CategoryPick({
    choices,
    invalid,
    onPick,
    triggerRef,
    value,
}: {
    choices: readonly Choice[];
    invalid: boolean;
    onPick: (id: string) => void;
    triggerRef?: RefObject<HTMLButtonElement | null>;
    value: string | null;
}) {
    const budgets = useIntlayer("dashboard-budgets").form;
    const copy = useIntlayer("dashboard-budget-dialogs");
    const money = useMoney();
    const free = choices.filter((choice) => !choice.taken);
    const taken = choices.filter((choice) => choice.taken);
    return (
        <Select
            items={[...free, ...taken].map((choice) => ({ label: choice.name, value: choice.id }))}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next);
                }
            }}
            value={value}
        >
            <SelectTrigger aria-invalid={invalid || undefined} aria-label={budgets.category.value} ref={triggerRef}>
                <SelectValue placeholder={copy.chooseCategory.value} />
            </SelectTrigger>
            <SelectContent>
                {free.map((choice) => (
                    <SelectItem key={choice.id} value={choice.id}>
                        <span className="flex w-full min-w-0 items-center justify-between gap-3">
                            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">{choice.name}</span>
                            <span className="dash-figure text-muted-foreground text-app-label shrink-0">
                                {budgets.thisMonth({ amount: money(choice.spent) })}
                            </span>
                        </span>
                    </SelectItem>
                ))}
                {free.length > 0 && taken.length > 0 ? <SelectSeparator /> : null}
                {taken.map((choice) => (
                    <SelectItem disabled key={choice.id} value={choice.id}>
                        <span className="flex w-full min-w-0 items-center justify-between gap-3">
                            <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">{choice.name}</span>
                            <span className="text-muted-foreground text-app-label shrink-0">
                                {copy.limit.alreadyBudgeted}
                            </span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function Locked({ children }: { children: ReactNode }) {
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    return (
        <div className="bg-app-input border-app-rule text-app-body text-app-ink rounded-app-sm h-app-control flex min-w-0 items-center justify-between gap-3 border px-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
            <span className="text-app-muted text-app-label shrink-0">{copy.fixed}</span>
        </div>
    );
}

type LimitMode =
    | { categoryId: string | null; kind: "new" }
    | { kind: "overall" }
    | { kind: "edit"; stored: StoredLimit };

// A limit set in another currency reads in the ledger's, valued as the overview values it.
const shownAmount = (ledger: Ledger, row: Budget | MainBudget, currency: string) =>
    Number(
        (row.currency === currency ? row.amount : standingAt(ledger, row, null, ledger.now).limit).toFixed(
            decimalsFor(currency)
        )
    );

// A limit no rate converts is edited in the currency it was set in.
const ownCurrency = (ledger: Ledger, { row }: StoredLimit) =>
    standingAt(ledger, row, null, ledger.now).ownLimit?.currency ?? null;

function initialAmount(ledger: Ledger, mode: LimitMode, currency: string) {
    if (mode.kind === "edit") {
        return shownAmount(ledger, mode.stored.row, currency);
    }
    if (mode.kind === "overall") {
        const { limits } = budgetsOverview(ledger, monthNow(ledger)).totals;
        return limits > 0 ? Number(limits.toFixed(decimalsFor(currency))) : null;
    }
    return null;
}

function monthNow(ledger: Ledger) {
    return periodOf(periodKeyOf(ledger.today, ledger.firstDayOfMonth), ledger.firstDayOfMonth);
}

const storedDayOf = (ledger: Ledger, row: Budget | MainBudget) =>
    row.startDate === null ? null : new Date(row.startDate + ledger.offsetAt(row.startDate)).toISOString().slice(0, 10);

const isDirty = (ledger: Ledger, stored: StoredLimit, draft: BudgetDraft, currency: string, storedDay: string | null) =>
    Math.abs(draft.amount) !== shownAmount(ledger, stored.row, currency) ||
    draft.type !== stored.row.type ||
    draft.startDay !== storedDay ||
    draft.name.trim() !== (stored.row.name ?? "").trim() ||
    draft.rollover !== stored.row.rollover;

function SubjectField({
    categoryId,
    invalid,
    onPick,
    overall,
    stored,
    triggerRef,
}: {
    categoryId: string | null;
    invalid: boolean;
    onPick: (id: string) => void;
    overall: boolean;
    stored: boolean;
    triggerRef?: RefObject<HTMLButtonElement | null>;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    const budgets = useIntlayer("dashboard-budgets").form;
    const categoryName = useCategoryName();
    const choices = useChoices();
    const target = categoryId === null ? undefined : ledger.budgetTargets.get(categoryId);
    if (overall) {
        return (
            <Field>
                <FieldLabel>{budgets.covers}</FieldLabel>
                <Locked>{copy.overallValue}</Locked>
            </Field>
        );
    }
    return (
        <Field data-invalid={invalid ? true : undefined}>
            <FieldLabel>{budgets.category}</FieldLabel>
            {stored ? (
                <Locked>{target ? categoryName(target) : ""}</Locked>
            ) : (
                <CategoryPick
                    choices={choices}
                    invalid={invalid}
                    onPick={onPick}
                    triggerRef={triggerRef}
                    value={categoryId}
                />
            )}
            {invalid ? <FieldError>{copy.pickCategory}</FieldError> : null}
        </Field>
    );
}

function StoredFields({
    day,
    invalid,
    name,
    onDay,
    onInvalid,
    onName,
    onRollover,
    placeholder,
    rollover,
}: {
    day: string;
    invalid: boolean;
    name: string;
    onDay: (day: string) => void;
    onInvalid: (invalid: boolean) => void;
    onName: (name: string) => void;
    onRollover: (rollover: boolean) => void;
    placeholder: string;
    rollover: boolean;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    const budgets = useIntlayer("dashboard-budgets").form;
    const id = useId();
    const carryId = `${id}-carry`;
    return (
        <>
            <div className="grid grid-cols-2 gap-3">
                <Field data-invalid={invalid ? true : undefined}>
                    <FieldLabel>{budgets.from}</FieldLabel>
                    <DayField
                        day={day}
                        invalid={invalid}
                        label={budgets.from.value}
                        max={ledger.today}
                        onDay={onDay}
                        onInvalid={onInvalid}
                    />
                    {invalid ? <FieldError>{copy.dateInvalid}</FieldError> : null}
                </Field>
                <Field>
                    <FieldLabel>{budgets.name}</FieldLabel>
                    <Input
                        aria-label={budgets.name.value}
                        onChange={(event) => onName(event.target.value)}
                        placeholder={placeholder || copy.optional.value}
                        value={name}
                    />
                </Field>
            </div>
            <div className="flex items-center justify-between gap-3">
                <span className="text-app-body text-app-ink font-medium" id={carryId}>
                    {budgets.carryOver}
                </span>
                <Switch
                    aria-labelledby={carryId}
                    checked={rollover}
                    className="data-checked:bg-app-ink"
                    onCheckedChange={onRollover}
                />
            </div>
        </>
    );
}

function AmountFields({
    amount,
    cadence,
    currency,
    error,
    inputRef,
    invalid,
    onAmount,
    onCadence,
    onDraft,
    onRefused,
}: {
    amount: number | null;
    cadence: Cadence;
    currency: string;
    error?: ReactNode;
    inputRef?: RefObject<HTMLInputElement | null>;
    invalid: boolean;
    onAmount: (amount: number | null) => void;
    onCadence: (cadence: Cadence) => void;
    onDraft?: (pending: boolean) => void;
    onRefused?: () => void;
}) {
    const budgets = useIntlayer("dashboard-budgets").form;
    return (
        <div className="flex flex-col gap-3.5">
            <MoneyInput
                amount={amount}
                currency={currency}
                error={error}
                inputRef={inputRef}
                invalid={invalid}
                label={budgets.limit}
                onDraft={onDraft}
                onRefused={onRefused}
                onValueChange={onAmount}
            />
            <Field>
                <FieldLabel>{budgets.every}</FieldLabel>
                <CadenceTabs cadence={cadence} label={budgets.every.value} onCadence={onCadence} />
            </Field>
        </div>
    );
}

function useLimitForm(mode: LimitMode) {
    const { ledger } = useDashboard();
    const stored = mode.kind === "edit" ? mode.stored : null;
    const storedDay = stored ? storedDayOf(ledger, stored.row) : null;
    const [categoryId, setCategoryId] = useState(() => initialCategory(mode));
    // Held from the start: a rate can arrive while the dialog is open.
    const [own] = useState(() => (stored ? ownCurrency(ledger, stored) : null));
    const currency = own ?? ledger.currency;
    const [typed, setAmount] = useState(() => initialAmount(ledger, mode, currency));
    const [cadence, setCadence] = useState<Cadence>(() => cadenceOf(stored?.row.type ?? BUDGET_TYPE.month));
    const [startDay, setStartDay] = useState<string | null>(storedDay);
    const [name, setName] = useState(stored?.row.name ?? "");
    const [rollover, setRollover] = useState(stored?.row.rollover ?? false);
    const [tried, setTried] = useState(false);
    const startInvalid = useRef(false);
    const [startShownInvalid, setStartShownInvalid] = useState(false);
    const setStartInvalid = (invalid: boolean) => {
        startInvalid.current = invalid;
        setStartShownInvalid((last) => (last === invalid ? last : invalid));
    };
    const amount = typed ?? 0;
    const type = BUDGET_TYPE[cadence];
    const overall = mode.kind === "overall" || stored?.table === "mainBudget";
    const subject = overall ? null : categoryId;
    const chosen = overall || categoryId !== null;
    const preview = chosen ? limitPreview(ledger, subject, { amount, startDay: stored ? startDay : null, type }) : null;
    const target = categoryId === null ? undefined : limitTargets(ledger).get(categoryId);
    const color = target?.color ?? "var(--color-app-muted)";
    const draft: BudgetDraft = { amount, name, rollover, startDay: stored ? startDay : null, type };
    const dirty = stored !== null && isDirty(ledger, stored, draft, currency, storedDay);
    return {
        amount,
        cadence,
        categoryId,
        chosen,
        color,
        currency,
        dirty,
        draft,
        name,
        overall,
        preview,
        rollover,
        setCadence,
        setCategoryId,
        setName,
        setAmount,
        setRollover,
        setStartDay,
        setStartInvalid,
        setTried,
        startDay,
        startInvalid,
        startShownInvalid,
        stored,
        storedDay,
        subject,
        target,
        tried,
        typed,
    };
}

function initialCategory(mode: LimitMode) {
    if (mode.kind === "new") {
        return mode.categoryId;
    }
    if (mode.kind === "edit" && mode.stored.table === "budgets" && "categoryId" in mode.stored.row) {
        return mode.stored.row.categoryId;
    }
    return null;
}

function limitRow(
    ledger: Ledger,
    stored: StoredLimit | null,
    categoryId: string | null,
    draft: BudgetDraft,
    currency: string,
    at: number
) {
    if (!stored) {
        return createdBudget(ledger, categoryId, draft, crypto.randomUUID(), at);
    }
    const fresh =
        (stored.table === "budgets" ? ledger.books.budgets : ledger.books.mainBudget).find(
            (each) => each.localId === stored.row.localId
        ) ?? stored.row;
    const kept = Math.abs(draft.amount) === shownAmount(ledger, fresh, currency);
    return editedBudget(ledger, stored.table, fresh, { ...draft, amount: kept ? null : draft.amount, currency }, at);
}

function useDialogCopy() {
    return useIntlayer("dashboard-budget-dialogs");
}

type DialogCopy = ReturnType<typeof useDialogCopy>;
type MoneyFormat = ReturnType<typeof useMoney>;

function limitTitleOf(stored: boolean, overall: boolean, copy: DialogCopy) {
    if (stored) {
        return copy.limit.editTitle;
    }
    return overall ? copy.limit.setOverallTitle : copy.limit.setCategoryTitle;
}

function limitSubmitLabelOf(stored: boolean, amount: number, pending: boolean, money: MoneyFormat, copy: DialogCopy) {
    if (stored) {
        return copy.limit.saveChanges;
    }
    if (amount > 0 && !pending) {
        return copy.limit.keepUnder({ amount: money(amount) });
    }
    return copy.limit.setLimit;
}

function amountErrorOf(pending: boolean, missing: boolean, money: MoneyFormat, copy: DialogCopy) {
    if (pending) {
        return copy.amountRequired;
    }
    return missing ? copy.limit.limitAbove({ zero: money(0) }) : undefined;
}

function LimitFooter({
    blocked,
    cancel,
    disabled,
    formId,
    getPro,
    onClose,
    onGetPro,
    submitLabel,
}: {
    blocked: boolean;
    cancel: ReactNode;
    disabled: boolean;
    formId: string;
    getPro: ReactNode;
    onClose: () => void;
    onGetPro: () => void;
    submitLabel: ReactNode;
}) {
    return (
        <>
            <Button onClick={onClose} type="button" variant="secondary">
                {cancel}
            </Button>
            {blocked ? (
                <Button onClick={onGetPro} type="button">
                    {getPro}
                </Button>
            ) : (
                <Button disabled={disabled} form={formId} type="submit">
                    {submitLabel}
                </Button>
            )}
        </>
    );
}

function LimitNotes({
    blocked,
    budgetedCount,
    categoryId,
    comparable,
    draft,
    dirty,
    preview,
    stored,
    storedDay,
}: {
    blocked: boolean;
    budgetedCount: number;
    categoryId: string | null;
    comparable: boolean;
    draft: BudgetDraft;
    dirty: boolean;
    preview: LimitPreview | null;
    stored: StoredLimit | null;
    storedDay: string | null;
}) {
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    return (
        <>
            {stored && preview && dirty ? (
                <EditNotes
                    categoryId={categoryId}
                    comparable={comparable}
                    draft={draft}
                    preview={preview}
                    stored={stored}
                    storedDay={storedDay}
                />
            ) : null}
            {blocked ? (
                <p className="text-app-warn text-app-label">
                    {copy.capLine({ count: budgetedCount, cap: FREE_BUDGETS })}
                </p>
            ) : null}
        </>
    );
}

function submitLimit({
    committer,
    copy,
    currency,
    db,
    draft,
    failed,
    ledger,
    newLimitBlocked,
    onClose,
    overall,
    setTried,
    stored,
    dirty,
    ready,
    startInvalid,
    subject,
}: {
    committer: ReturnType<typeof useLedgerCommitter>;
    copy: DialogCopy;
    currency: string;
    db: ReturnType<typeof useLedgerDb>;
    draft: BudgetDraft;
    failed: string;
    ledger: Ledger;
    newLimitBlocked: (id: string | null) => boolean;
    onClose: () => void;
    overall: boolean;
    ready: boolean;
    setTried: (tried: boolean) => void;
    startInvalid: RefObject<boolean>;
    stored: StoredLimit | null;
    dirty: boolean;
    subject: string | null;
}) {
    if (!ready || startInvalid.current) {
        setTried(true);
        return;
    }
    if (stored && !dirty) {
        onClose();
        return;
    }
    if (!stored && newLimitBlocked(subject)) {
        onClose();
        openPaywall("budgets");
        return;
    }
    const row = limitRow({ ...ledger, books: ledgerBooks(db) }, stored, subject, draft, currency, Date.now());
    onClose();
    void committer.commit([row], {
        failed,
        saved: overall ? copy.toast.overallSaved.value : copy.limit.savedToast.value,
    });
}

function EditActions({ label, onDelete }: { label: string; onDelete: () => void }) {
    const copy = useIntlayer("dashboard-budget-dialogs").limit;
    const { menu } = useIntlayer("dashboard-budgets");
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={menu.more({ name: label }).value}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56" side="top" sideOffset={6}>
                <DropdownMenuItem onClick={onDelete} variant="destructive">
                    {copy.deleteMenu}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function LimitDialog({
    mode,
    onClose,
    onExited,
    onSwitch,
    open,
}: {
    mode: LimitMode;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: BudgetFlow) => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const budgets = useIntlayer("dashboard-budgets");
    const copy = useIntlayer("dashboard-budget-dialogs");
    const paywall = useIntlayer("paywall");
    const locked = useProLocked();
    const budgetedCategoryIds = ledger.books.budgets.flatMap((budget) =>
        budget.deletedAt === null && budget.categoryId !== null ? [budget.categoryId] : []
    );
    const budgetsFull = locked && budgetedCategoryIds.length >= FREE_BUDGETS;
    const newLimitBlocked = (id: string | null) =>
        mode.kind === "new" && blocksNewBudget(id, budgetedCategoryIds, budgetsFull);
    const { form } = budgets;
    const money = useMoney();
    const categoryName = useCategoryName();
    const formId = useId();
    const categoryRef = useRef<HTMLButtonElement>(null);
    const amountRef = useRef<HTMLInputElement>(null);
    const {
        amount,
        cadence,
        categoryId,
        chosen,
        color,
        currency,
        dirty,
        draft,
        name,
        overall,
        preview,
        rollover,
        setCadence,
        setCategoryId,
        setName,
        setAmount,
        setRollover,
        setStartDay,
        setStartInvalid,
        setTried,
        startDay,
        startInvalid,
        startShownInvalid,
        stored,
        storedDay,
        subject,
        target,
        tried,
        typed,
    } = useLimitForm(mode);
    const amountDraft = useAmountDraft();
    const missingCategory = tried && !chosen;
    const amountPending = tried && amountDraft.pending;
    const missingAmount = tried && (typed === null || amount <= 0);
    const amountInvalid = amountPending || missingAmount;
    const amountError = amountErrorOf(amountPending, missingAmount, (value) => money(value, currency), copy);
    const ready = chosen && amount > 0 && !amountDraft.pending;
    const blocked = !stored && newLimitBlocked(subject);
    const title = limitTitleOf(stored !== null, overall, copy);
    const submitLabel = limitSubmitLabelOf(stored !== null, amount, amountDraft.pending, money, copy);
    const categoryLabel = target ? categoryName(target) : "";
    const blankCreate = mode.kind === "new" && mode.categoryId === null;
    const initialFocus = () => (blankCreate ? categoryRef.current : amountRef.current);
    const unchanged = stored !== null && !dirty;
    // Spending is in the ledger's currency, so it says nothing about a limit in another one.
    const comparable = currency === ledger.currency;
    const showPreview = preview !== null && (!stored || !dirty) && amount > 0 && (chosen || overall) && comparable;
    return (
        <BudgetShell
            footer={
                <LimitFooter
                    blocked={blocked}
                    cancel={form.cancel}
                    disabled={unchanged}
                    formId={formId}
                    getPro={paywall.getPro}
                    onClose={onClose}
                    onGetPro={() => {
                        onClose();
                        openPaywall("budgets");
                    }}
                    submitLabel={submitLabel}
                />
            }
            footerLead={
                stored ? (
                    <EditActions
                        label={categoryLabel || (overall ? budgets.allSpending.value : "")}
                        onDelete={() => onSwitch({ budgetId: stored.row.localId, kind: "delete" })}
                    />
                ) : undefined
            }
            initialFocus={initialFocus}
            onClose={onClose}
            onExited={onExited}
            open={open}
            size="md"
            title={title}
        >
            <form
                className="flex flex-col gap-3.5"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!ready || startInvalid.current) {
                        setTried(true);
                        if (!chosen) {
                            categoryRef.current?.focus();
                        } else if (!ready) {
                            amountRef.current?.focus();
                        }
                        return;
                    }
                    submitLimit({
                        committer,
                        copy,
                        currency,
                        db,
                        draft,
                        dirty,
                        failed: form.failed.value,
                        ledger,
                        newLimitBlocked,
                        onClose,
                        overall,
                        ready,
                        setTried,
                        startInvalid,
                        stored,
                        subject,
                    });
                }}
            >
                <SubjectField
                    categoryId={categoryId}
                    invalid={missingCategory}
                    onPick={setCategoryId}
                    overall={overall}
                    stored={stored !== null}
                    triggerRef={categoryRef}
                />
                <AmountFields
                    amount={typed ?? (missingAmount ? 0 : null)}
                    cadence={cadence}
                    currency={currency}
                    error={amountError}
                    inputRef={amountRef}
                    invalid={amountInvalid}
                    onAmount={setAmount}
                    onCadence={(next) => {
                        setCadence(next);
                        setStartDay(stored && next === cadenceOf(stored.row.type) ? storedDay : null);
                        setStartInvalid(false);
                    }}
                    onDraft={amountDraft.report}
                    onRefused={() => setTried(true)}
                />
                {stored ? (
                    <StoredFields
                        day={startDay ?? preview?.current.from ?? ledger.today}
                        invalid={startShownInvalid}
                        name={name}
                        onDay={setStartDay}
                        onInvalid={setStartInvalid}
                        onName={setName}
                        onRollover={setRollover}
                        placeholder={overall ? budgets.allSpending.value : categoryLabel}
                        rollover={rollover}
                    />
                ) : null}
                {showPreview && preview ? (
                    <PreviewBars
                        amount={amount}
                        cadence={cadence}
                        color={overall ? "var(--color-app-muted)" : color}
                        draft={!stored}
                        preview={preview}
                    />
                ) : null}
            </form>
            <LimitNotes
                blocked={blocked}
                budgetedCount={budgetedCategoryIds.length}
                categoryId={subject}
                comparable={comparable}
                draft={draft}
                dirty={dirty}
                preview={preview}
                stored={stored}
                storedDay={storedDay}
            />
        </BudgetShell>
    );
}

function DeleteLimit({
    onClose,
    onExited,
    open,
    stored,
}: {
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    stored: StoredLimit;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const budgets = useIntlayer("dashboard-budgets");
    const copy = useIntlayer("dashboard-budget-dialogs");
    const categoryName = useCategoryName();
    const navigate = useNavigate();
    const onDetail = useLocation({ select: (location) => location.pathname.startsWith("/budgets/") });
    const categoryId = stored.table === "budgets" && "categoryId" in stored.row ? stored.row.categoryId : null;
    const target = categoryId === null ? undefined : ledger.budgetTargets.get(categoryId);
    const name = stored.row.name?.trim() || (target ? categoryName(target) : copy.limit.overallValue.value);
    const remove = () => {
        const books = ledgerBooks(db);
        const fresh =
            (stored.table === "budgets" ? books.budgets : books.mainBudget).find(
                (each) => each.localId === stored.row.localId
            ) ?? stored.row;
        onClose();
        const overall = categoryId === null;
        committer.commitWithUndo([deletedBudget(stored.table, fresh, Date.now())], {
            after:
                onDetail && overall
                    ? navigate({
                          search: (prev) => prev,
                          to: "/budgets",
                          viewTransition: viewTransition("push-left", { back: true }),
                      })
                    : undefined,
            failed: budgets.delete.failed.value,
            onUndone: () =>
                committer.notify({
                    text: overall ? copy.toast.overallRestored.value : copy.toast.restored.value,
                }),
            text: overall ? copy.toast.overallDeleted.value : copy.toast.deleted.value,
        });
    };
    return (
        <DeleteShell
            cancelLabel={budgets.form.cancel}
            confirmLabel={copy.limit.deleteConfirm}
            description={categoryId === null ? copy.limit.deleteOverallBody : copy.limit.deleteBody}
            onClose={onClose}
            onConfirm={remove}
            onExited={onExited}
            open={open}
            showCloseButton={false}
            size="sm"
            title={categoryId === null ? copy.limit.deleteOverallTitle : copy.limit.deleteTitle({ name })}
        />
    );
}

export function BudgetDialogs({
    flow,
    onClose,
    onExited,
    onSwitch,
    open,
}: {
    flow: BudgetFlow;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: BudgetFlow) => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    switch (flow.kind) {
        case "new": {
            return (
                <LimitDialog
                    key={flow.categoryId ?? "new"}
                    mode={flow}
                    onClose={onClose}
                    onExited={onExited}
                    onSwitch={onSwitch}
                    open={open}
                />
            );
        }
        case "overall": {
            return <LimitDialog mode={flow} onClose={onClose} onExited={onExited} onSwitch={onSwitch} open={open} />;
        }
        case "edit":
        case "delete": {
            const stored = storedLimit(ledger, flow.budgetId);
            if (!stored) {
                return null;
            }
            return flow.kind === "edit" ? (
                <LimitDialog
                    key={flow.budgetId}
                    mode={{ kind: "edit", stored }}
                    onClose={onClose}
                    onExited={onExited}
                    onSwitch={onSwitch}
                    open={open}
                />
            ) : (
                <DeleteLimit onClose={onClose} onExited={onExited} open={open} stored={stored} />
            );
        }
        default: {
            return <PlanDialogs flow={flow} onClose={onClose} onExited={onExited} open={open} />;
        }
    }
}
