import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { accountLook } from "@outlayr/money/ledger-log";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { FormEvent, ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile } from "@/components/ledger/tiles";
import { anyPendingDraft, useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import { DateField } from "@/components/ui/date-field";
import { ExchangeField } from "@/components/ui/exchange-field";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsPanels, TabsTrigger } from "@/components/ui/tabs";
import { parseAmount } from "@/lib/account-writes";
import { wallInstant, wallText } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { quoteDirection } from "@/lib/exchange-quote";
import { addDays } from "@/lib/ledger";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";
import {
    arrivalAmount,
    createdTransfer,
    currencyPerUsd,
    marketRate,
    newTransferInput,
    newTransferProblem,
    newTransferValues,
    repriced,
    resetRate,
    rewired,
    transferAccounts,
    withArrived,
    withRate,
    withSent,
} from "@/lib/transfer-create";
import type { NewTransferProblem, NewTransferValues } from "@/lib/transfer-create";

import type { GoalFlow } from "./flow-context";
import { GoalConfirm, GoalDialog } from "./goal-dialog";
import { GoalMoneyField } from "./goal-money-field";
import { useGoalCommitter } from "./goal-toast";
import {
    afterDeposit,
    createdGoal,
    deletedGoal,
    demand,
    draftProblems,
    editedGoal,
    editedTarget,
    goalViews,
    monthlyNeed,
    targetInstant,
} from "./model";
import type { GoalView } from "./model";
import { useGoalMoney } from "./parts";
import { useAccountRows } from "./shared";

const DEFAULT_SPAN_DAYS = 365;
const plainAmount = (amount: number, currency: string) => {
    const decimals = decimalsFor(currency);
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: decimals }).format(
        amount
    );
};

// The dialog stays mounted through its exit, so a second Enter must not send the row twice.
function useSubmitOnce() {
    const sent = useRef(false);
    return {
        claim: () => {
            if (sent.current) {
                return false;
            }
            sent.current = true;
            return true;
        },
        release: () => {
            sent.current = false;
        },
    };
}

function PreviewRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-8.5 items-center justify-between gap-3 border-b py-1 last:border-b-0">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 whitespace-nowrap">{children}</span>
        </div>
    );
}

function AccountPick({
    invalid,
    onPick,
    rows,
    value,
}: {
    invalid: boolean;
    onPick: (id: string) => void;
    rows: readonly AccountRow[];
    value: string | null;
}) {
    const { dialog } = useIntlayer("dashboard-goals");
    return (
        <Select
            items={rows.map((row) => ({ label: row.name, value: row.id }))}
            onValueChange={(next) => next !== null && onPick(next)}
            value={value}
        >
            <SelectTrigger aria-invalid={invalid || undefined} aria-label={dialog.account.value}>
                <SelectValue placeholder={dialog.noAccounts.value} />
            </SelectTrigger>
            <SelectContent>
                {rows.map((row) => (
                    <SelectItem className="data-selected:bg-app-fill" key={row.id} value={row.id}>
                        <span className="flex w-full min-w-0 items-center justify-between gap-2">
                            <span className="min-w-0 truncate">{row.name}</span>
                            <span className="text-muted-foreground text-app-caption font-mono">{row.currency}</span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function NoAccounts({
    finalFocus,
    onClose,
    open,
}: {
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    open: boolean;
}) {
    const { cancel, dialog } = useIntlayer("dashboard-goals");
    const { open: openAccount } = useAccountFlows();
    return (
        <GoalDialog
            finalFocus={finalFocus}
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button
                        onClick={() => {
                            onClose();
                            openAccount({ kind: "create", type: "bank" });
                        }}
                        type="button"
                        variant="default"
                    >
                        {dialog.createAccount}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            title={dialog.newTitle}
        >
            <Field className="gap-1.5">
                <FieldLabel>{dialog.account}</FieldLabel>
                <Select disabled items={[]} value={null}>
                    <SelectTrigger aria-label={dialog.account.value}>
                        <SelectValue placeholder={dialog.noAccounts.value} />
                    </SelectTrigger>
                </Select>
            </Field>
            <p className="text-muted-foreground text-app-label leading-5">{dialog.noAccountsBody}</p>
        </GoalDialog>
    );
}

function LockedAccount({ row }: { row: Pick<AccountRow, "name"> }) {
    const { dialog } = useIntlayer("dashboard-goals");
    return <PreviewRow label={dialog.account}>{row.name}</PreviewRow>;
}

function DeadlineTabs({ onPick, value }: { onPick: (next: "none" | "date") => void; value: "none" | "date" }) {
    const { dialog } = useIntlayer("dashboard-goals");
    return (
        <Tabs
            className="gap-0"
            onValueChange={(next) => {
                if (next === "none" || next === "date") {
                    onPick(next);
                }
            }}
            value={value}
        >
            <TabsList aria-label={dialog.deadline.value} className="bg-app-fill w-full p-1" size="input">
                <TabsTrigger
                    className="h-full flex-1 duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)"
                    value="none"
                >
                    {dialog.noDeadline}
                </TabsTrigger>
                <TabsTrigger
                    className="h-full flex-1 duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)"
                    value="date"
                >
                    {dialog.byDate}
                </TabsTrigger>
            </TabsList>
        </Tabs>
    );
}

function DeadlineField({
    bad,
    day,
    focusRef,
    label,
    min,
    onDay,
    onInvalid,
}: {
    bad: boolean;
    day: string | null;
    focusRef: RefObject<HTMLDivElement | null>;
    label: string;
    min?: string;
    onDay: (day: string | null) => void;
    onInvalid: (invalid: boolean) => void;
}) {
    const { dateRequired } = useIntlayer("dashboard-goals");
    return (
        <Field className="gap-1.5" data-invalid={bad ? true : undefined}>
            <FieldLabel>{label}</FieldLabel>
            <div ref={focusRef}>
                {day === null ? (
                    <DateField
                        ariaLabel={label}
                        invalid={bad}
                        min={min}
                        onInvalid={onInvalid}
                        onValue={(next) => onDay(next)}
                        optional
                        value={null}
                    />
                ) : (
                    <DateField
                        ariaLabel={label}
                        invalid={bad}
                        min={min}
                        onInvalid={onInvalid}
                        onValue={(next) => onDay(next)}
                        value={day}
                    />
                )}
            </div>
            {bad ? <FieldError>{dateRequired}</FieldError> : null}
        </Field>
    );
}

interface SaveDraft {
    account: AccountRow;
    day: string | null;
    name: string;
    target: number;
}

function useSaveGoal({
    onClose,
    onSwitch,
    view,
}: {
    onClose: () => void;
    onSwitch: (flow: GoalFlow) => void;
    view: GoalView | null;
}) {
    const { ledger } = useDashboard();
    const committer = useGoalCommitter();
    const copy = useIntlayer("dashboard-goals");
    const save = ({ account, day, name, target }: SaveDraft, at: number) => {
        if (!view && !account.exact) {
            onSwitch({ account: account.name, currency: account.currency, kind: "unvalued" });
            return true;
        }
        const { books } = committer.current();
        const kept = view && day !== null && day === view.targetDay ? view.goal.targetDate : null;
        const targetDate = day === null ? null : (kept ?? targetInstant(ledger, day));
        const named = name.trim() === "" ? account.name : name.trim();
        const values = { name: named, targetAmount: target, targetDate };
        const row = view
            ? editedGoal(books, view.goal, values, at)
            : createdGoal(
                  books,
                  { ...values, accountId: account.id, currency: ledger.currency, startAmount: account.value },
                  crypto.randomUUID(),
                  at
              );
        const failed = copy.dialog.saveFailed({ name: named }).value;
        if (!row) {
            committer.setError(failed);
            return false;
        }
        const saved = view ? copy.toast.saved({ name: named }).value : copy.toast.created({ name: named }).value;
        if (!committer.commit([row], { failed, saved })) {
            return false;
        }
        onClose();
        return true;
    };
    return { error: committer.error, save };
}

function FormFooter({
    dim,
    formId,
    onClose,
    onSwitch,
    view,
}: {
    dim: boolean;
    formId: string;
    onClose: () => void;
    onSwitch: (flow: GoalFlow) => void;
    view: GoalView | null;
}) {
    const { cancel, dialog } = useIntlayer("dashboard-goals");
    return (
        <>
            {view ? (
                <Button
                    className="text-destructive me-auto px-2 max-sm:px-0"
                    onClick={() => onSwitch({ goalId: view.id, kind: "delete" })}
                    type="button"
                    variant="ghost"
                >
                    {dialog.deleteGoal}
                </Button>
            ) : null}
            <Button onClick={onClose} type="button" variant="outline">
                {cancel}
            </Button>
            <Button className={dim ? "opacity-50" : undefined} form={formId} type="submit" variant="default">
                {view ? dialog.saveGoal : dialog.setGoal}
            </Button>
        </>
    );
}

function FormPreview({
    account,
    datedWrong,
    day,
    saved,
    target,
    view,
}: {
    account: AccountRow;
    datedWrong: boolean;
    day: string | null;
    saved: number;
    target: number;
    view: GoalView | null;
}) {
    const { ledger } = useDashboard();
    const { dialog, panel } = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    if (view && !view.comparable) {
        return null;
    }
    if (datedWrong) {
        return null;
    }
    const currency = view ? view.savedCurrency : ledger.currency;
    if (day === null) {
        return (
            <div className="border-t pt-3">
                <PreviewRow label={dialog.holdsTodayLabel}>{format(saved, currency)}</PreviewRow>
            </div>
        );
    }
    const goalTarget = view ? editedTarget(ledger, view, target) : target;
    const asked = view
        ? demand(ledger, saved, view.start, view.startDay, goalTarget, day)
        : demand(ledger, saved, saved, ledger.today, goalTarget, day);
    if (asked === null) {
        return null;
    }
    if (asked.reached) {
        return (
            <div className="border-t pt-3">
                <PreviewRow label={dialog.already({ account: account.name })}>{format(saved, currency)}</PreviewRow>
            </div>
        );
    }
    const need = monthlyNeed(ledger, asked.remaining, day);
    return (
        <div className="border-t pt-3">
            <PreviewRow label={panel.neededAMonth}>{format(need.monthly, ledger.currency)}</PreviewRow>
        </div>
    );
}

const initialTabOf = (deadline: boolean, view: GoalView | null): "none" | "date" => {
    if (deadline) {
        return "date";
    }
    return view && view.targetDay === null ? "none" : "date";
};

function useGoalDraft(today: string, view: GoalView | null, deadline: boolean) {
    const initialDay = view ? view.targetDay : addDays(today, DEFAULT_SPAN_DAYS);
    const [day, setDay] = useState<string | null>(initialDay);
    const [tab, setTab] = useState<"none" | "date">(() => initialTabOf(deadline, view));
    const lastDay = useRef<string | null>(initialDay ?? addDays(today, DEFAULT_SPAN_DAYS));
    const pickTab = (next: "none" | "date") => {
        if (next === "none") {
            setTab("none");
            setDay(null);
            return;
        }
        setTab("date");
        if (day === null) {
            setDay(lastDay.current ?? addDays(today, DEFAULT_SPAN_DAYS));
        }
    };
    const pickDay = (next: string | null) => {
        setDay(next);
        if (next !== null) {
            lastDay.current = next;
        }
    };
    return { day, pickDay, pickTab, tab };
}

function AccountSection({
    accountId,
    invalid,
    onPick,
    rows,
    view,
}: {
    accountId: string | null;
    invalid: boolean;
    onPick: (id: string) => void;
    rows: readonly AccountRow[];
    view: GoalView | null;
}) {
    const { dialog } = useIntlayer("dashboard-goals");
    if (view) {
        return <LockedAccount row={view.account} />;
    }
    return (
        <Field className="gap-1.5" data-invalid={invalid ? true : undefined}>
            <FieldLabel>{dialog.account}</FieldLabel>
            <AccountPick invalid={invalid} onPick={onPick} rows={rows} value={accountId} />
            {invalid ? <FieldError>{dialog.accountRequired}</FieldError> : null}
        </Field>
    );
}

function GoalDeadlineSection({
    bad,
    day,
    focusRef,
    min,
    onDay,
    onInvalid,
    onPick,
    tab,
}: {
    bad: boolean;
    day: string | null;
    focusRef: RefObject<HTMLDivElement | null>;
    min: string;
    onDay: (day: string | null) => void;
    onInvalid: (invalid: boolean) => void;
    onPick: (next: "none" | "date") => void;
    tab: "none" | "date";
}) {
    const { dialog } = useIntlayer("dashboard-goals");
    return (
        <div>
            <DeadlineTabs onPick={onPick} value={tab} />
            <TabsPanels>
                {tab === "date" ? (
                    <div className="app-goal-tab pt-3">
                        <DeadlineField
                            bad={bad}
                            day={day}
                            focusRef={focusRef}
                            label={dialog.deadline.value}
                            min={min}
                            onDay={onDay}
                            onInvalid={onInvalid}
                        />
                    </div>
                ) : null}
            </TabsPanels>
        </div>
    );
}

function GoalPreview({
    account,
    datedWrong,
    day,
    pending,
    saved,
    target,
    view,
}: {
    account: AccountRow | null;
    datedWrong: boolean;
    day: string | null;
    pending: boolean;
    saved: number;
    target: number;
    view: GoalView | null;
}) {
    if (!account || target <= 0 || pending) {
        return null;
    }
    return (
        <FormPreview account={account} datedWrong={datedWrong} day={day} saved={saved} target={target} view={view} />
    );
}

function submitGoalForm({
    account,
    amountDraft,
    dateIncomplete,
    dateInvalid,
    day,
    name,
    once,
    problems,
    save,
    setTried,
    target,
}: {
    account: AccountRow | null;
    amountDraft: { pending: boolean };
    dateIncomplete: boolean;
    dateInvalid: { current: boolean };
    day: string | null;
    name: string;
    once: ReturnType<typeof useSubmitOnce>;
    problems: ReturnType<typeof draftProblems>;
    save: ReturnType<typeof useSaveGoal>["save"];
    setTried: (tried: boolean) => void;
    target: number | null;
}) {
    setTried(true);
    if (problems.length > 0 || dateInvalid.current || dateIncomplete || !account || amountDraft.pending) {
        return;
    }
    if (!once.claim()) {
        return;
    }
    const done = save({ account, day, name, target: target ?? 0 }, Date.now());
    if (!done) {
        once.release();
    }
}

const savedOf = (view: GoalView | null, account: AccountRow | null) =>
    view ? view.saved : Math.max(0, account?.value ?? 0);

const formDim = (shown: readonly string[], target: number | null, dateIncomplete: boolean, pending: boolean) =>
    shown.length > 0 || target === null || dateIncomplete || pending;

const dateBadOf = (dateShownInvalid: boolean, shown: readonly string[], tried: boolean, dateIncomplete: boolean) =>
    dateShownInvalid || shown.includes("date") || (tried && dateIncomplete);

function GoalForm({
    deadline = false,
    finalFocus,
    onClose,
    onSwitch,
    open,
    view,
}: {
    deadline?: boolean;
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    onSwitch: (flow: GoalFlow) => void;
    open: boolean;
    view: GoalView | null;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-goals");
    const { dialog } = copy;
    const format = useGoalMoney();
    const formId = useId();
    const { error, save } = useSaveGoal({ onClose, onSwitch, view });
    const once = useSubmitOnce();
    const amountDraft = useAmountDraft();
    const rows = useAccountRows();
    const [accountId, setAccountId] = useState(view?.account.id ?? rows[0]?.id ?? null);
    const [name, setName] = useState(view?.name ?? "");
    const { day, pickDay, pickTab, tab } = useGoalDraft(ledger.today, view, deadline);
    const [tried, setTried] = useState(false);
    const dateInvalid = useRef(false);
    const [dateShownInvalid, setDateShownInvalid] = useState(false);
    const deadlineRef = useRef<HTMLDivElement>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    const targetRef = useRef<HTMLDivElement>(null);
    const onDateInvalid = (invalid: boolean) => {
        dateInvalid.current = invalid;
        setDateShownInvalid((last) => (last === invalid ? last : invalid));
    };
    const initialFocus = () => {
        if (deadline) {
            return deadlineRef.current?.querySelector<HTMLButtonElement>("button") ?? null;
        }
        if (view) {
            return nameRef.current;
        }
        return targetRef.current?.querySelector<HTMLInputElement>("input") ?? null;
    };
    const account = rows.find((row) => row.id === accountId) ?? view?.account ?? null;
    const currency = view?.goal.currency ?? ledger.currency;
    const [target, setTarget] = useState<number | null>(view?.goal.targetAmount ?? null);
    if (!view && rows.length === 0) {
        return <NoAccounts finalFocus={finalFocus} onClose={onClose} open={open} />;
    }
    const problems = draftProblems(ledger, { accountId, amount: target, currency, day, name }, view?.targetDay ?? null);
    const shown = tried ? problems : [];
    const dateIncomplete = tab === "date" && day === null;
    const zero = format(0, currency);
    const saved = savedOf(view, account);
    const dim = formDim(shown, target, dateIncomplete, amountDraft.pending);
    const dateBad = dateBadOf(dateShownInvalid, shown, tried, dateIncomplete);
    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        submitGoalForm({
            account,
            amountDraft,
            dateIncomplete,
            dateInvalid,
            day,
            name,
            once,
            problems,
            save,
            setTried,
            target,
        });
    };
    return (
        <GoalDialog
            finalFocus={finalFocus}
            footer={<FormFooter dim={dim} formId={formId} onClose={onClose} onSwitch={onSwitch} view={view} />}
            initialFocus={initialFocus}
            onClose={onClose}
            open={open}
            title={view ? dialog.editTitle : dialog.newTitle}
        >
            <form className="flex min-w-0 flex-col gap-3" id={formId} noValidate onSubmit={onSubmit}>
                <AccountSection
                    accountId={accountId}
                    invalid={shown.includes("account")}
                    onPick={setAccountId}
                    rows={rows}
                    view={view}
                />
                <Field className="gap-1.5">
                    <FieldLabel htmlFor={`${formId}-name`}>{dialog.name}</FieldLabel>
                    <Input
                        id={`${formId}-name`}
                        onChange={(event) => setName(event.target.value)}
                        placeholder={account?.name}
                        ref={nameRef}
                        value={name}
                    />
                </Field>
                <div ref={targetRef}>
                    <GoalMoneyField
                        amount={target}
                        currency={currency}
                        error={shown.includes("amount") ? copy.amountRequired({ zero }) : null}
                        invalid={shown.includes("amount")}
                        label={dialog.target}
                        onAmount={setTarget}
                        onDraft={amountDraft.report}
                        requiredMessage={copy.amountRequired({ zero })}
                    />
                </div>
                <GoalDeadlineSection
                    bad={dateBad}
                    day={day}
                    focusRef={deadlineRef}
                    min={addDays(ledger.today, 1)}
                    onDay={pickDay}
                    onInvalid={onDateInvalid}
                    onPick={(next) => {
                        onDateInvalid(false);
                        pickTab(next);
                    }}
                    tab={tab}
                />
                <GoalPreview
                    account={account}
                    datedWrong={problems.includes("date")}
                    day={day}
                    pending={amountDraft.pending}
                    saved={saved}
                    target={target ?? 0}
                    view={view}
                />
                {error ? <FieldError>{error}</FieldError> : null}
            </form>
        </GoalDialog>
    );
}

function Unvalued({
    account,
    currency,
    finalFocus,
    onClose,
    open,
}: {
    account: string;
    currency: string;
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    open: boolean;
}) {
    const { dialog } = useIntlayer("dashboard-goals");
    return (
        <GoalDialog
            finalFocus={finalFocus}
            footer={
                <Button onClick={onClose} type="button">
                    {dialog.ok}
                </Button>
            }
            onClose={onClose}
            open={open}
            showCloseButton={false}
            title={dialog.unvaluedTitle}
        >
            <p className="text-muted-foreground text-app-body text-wrap">
                {dialog.unvaluedBody({ account, currency })}
            </p>
        </GoalDialog>
    );
}

const nowMs = () => Date.now();

function DeleteGoal({
    finalFocus,
    onClose,
    open,
    view,
}: {
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    open: boolean;
    view: GoalView;
}) {
    const committer = useLedgerCommitter({ holdMs: 6000, tone: "success" });
    const [error, setError] = useState<string | null>(null);
    const { cancel, delete: copy } = useIntlayer("dashboard-goals");
    const once = useSubmitOnce();
    const navigate = useNavigate();
    const onDetail = useLocation({ select: (location) => location.pathname.startsWith("/goals/") });
    const remove = () => {
        if (!once.claim()) {
            return;
        }
        const failed = copy.failed({ name: view.name }).value;
        try {
            committer.commitWithUndo([deletedGoal(view.goal, nowMs())], {
                failed,
                text: copy.toast({ name: view.name }).value,
            });
        } catch {
            setError(failed);
            once.release();
            return;
        }
        onClose();
        if (onDetail) {
            void navigate({ to: "/goals", viewTransition: viewTransition("push-left", { back: true }) });
        }
    };
    return (
        <GoalConfirm
            description={
                <>
                    {copy.body({ account: view.account.name })}
                    {error ? (
                        <span className="text-destructive block" role="alert">
                            {error}
                        </span>
                    ) : null}
                </>
            }
            finalFocus={finalFocus}
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button onClick={remove} type="button" variant="destructive">
                        {copy.confirm}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            title={copy.title({ name: view.name })}
        />
    );
}

function TransferPreview({ after, view }: { after: number; view: GoalView }) {
    const { ledger } = useDashboard();
    const { add, pace } = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const progress =
        view.targetDay === null ? null : demand(ledger, after, view.start, view.startDay, view.target, view.targetDay);
    const fraction = Math.min(1, Math.max(0, progress?.fraction ?? after / view.target));
    const even = progress?.standing ? Math.min(1, Math.max(0, progress.standing.expected / view.target)) : null;
    const reached = progress?.reached ?? after >= view.target;
    const remaining = Math.max(0, view.target - after);
    return (
        <div className="app-rise-in flex flex-col gap-2 pt-1">
            <div className="bg-app-strong rounded-app-xs relative h-1.5 overflow-hidden">
                <ChartSpan className="bg-app-ink block h-full rounded-[inherit]" value={fraction * 100} />
                {even === null ? null : (
                    <ChartSpan
                        className="bg-app-ink absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2"
                        value={even * 100}
                        dimension="left"
                        style={{ boxShadow: "0 0 0 1px var(--color-app-bg)" }}
                    />
                )}
            </div>
            <div className="flex flex-col">
                <PreviewRow label={add.balanceAfter}>{format(after, view.savedCurrency)}</PreviewRow>
                {reached ? (
                    <PreviewRow
                        label={
                            <span className="text-app-ink flex items-center gap-1.5">
                                <Glyph icon={Tick02Icon} size={14} />
                                {pace.reached}
                            </span>
                        }
                    >
                        <span className="inline-block animate-[app-badge-tick_var(--duration-app-dissolve)_var(--ease-app-dissolve)_200ms_both]">
                            {percent(1)}
                        </span>
                    </PreviewRow>
                ) : (
                    <PreviewRow label={add.toGo}>{format(remaining, view.targetCurrency)}</PreviewRow>
                )}
            </div>
        </div>
    );
}

/** A pending amount publishes nothing, so the preview shows its empty state. */
const showTransferPreview = (arriving: number, error: ReactNode, comparable: boolean, pending: boolean) =>
    !pending && arriving > 0 && error === null && comparable;

interface DraftState {
    pending: boolean;
    report: (pending: boolean) => void;
}

const handPairOf = (values: NewTransferValues, sent: number | null, arrived: number | null) => {
    if (!values.arrivedByHand) {
        return null;
    }
    if (values.handRate !== null) {
        return values.handRate;
    }
    return (sent ?? 0) > 0 && (arrived ?? 0) > 0 ? (arrived ?? 0) / (sent ?? 0) : null;
};

const sourceNameOf = (fromCurrency: string, intoCurrency: string, official: string) =>
    [fromCurrency, intoCurrency].includes("VES") ? "BCV" : official;

function amountErrorOf({
    add,
    copy,
    format,
    from,
    fromCurrency,
    overdrawn,
    problem,
}: {
    add: ReturnType<typeof useIntlayer<"dashboard-goals">>["add"];
    copy: ReturnType<typeof useIntlayer<"dashboard-goals">>;
    format: ReturnType<typeof useGoalMoney>;
    from: AccountRow | null;
    fromCurrency: string;
    overdrawn: boolean;
    problem: NewTransferProblem | "overdrawn" | null;
}): ReactNode {
    if (problem === "amount") {
        return copy.amountRequired({ zero: format(0, fromCurrency) });
    }
    if ((problem === "overdrawn" || overdrawn) && from) {
        return add.onlyHolds({ account: from.name, amount: format(from.balance, from.currency) });
    }
    return null;
}

const transferDim = (
    amountError: ReactNode,
    sent: number | null,
    pending: boolean,
    problem: NewTransferProblem | "overdrawn" | null
) => amountError !== null || (sent ?? 0) <= 0 || pending || problem !== null;

const submitLabelOf = ({
    add,
    currency,
    dim,
    format,
    pending,
    sent,
}: {
    add: ReturnType<typeof useIntlayer<"dashboard-goals">>["add"];
    currency: string;
    dim: boolean;
    format: ReturnType<typeof useGoalMoney>;
    pending: boolean;
    sent: number | null;
}) => {
    if (!dim && (sent ?? 0) > 0 && !pending) {
        return add.submit({ amount: format(sent ?? 0, currency) });
    }
    return add.submitEmpty;
};

function CombinedTransferField({
    amountDraft,
    amountError,
    arrived,
    arrivedDraft,
    fromCurrency,
    handPair,
    intoCurrency,
    locale,
    official,
    onChange,
    onPick,
    onRate,
    onReset,
    problem,
    rateDraft,
    rateReplaced,
    sourceName,
    sources,
    to,
    values,
}: {
    amountDraft: DraftState;
    amountError: ReactNode;
    arrived: number | null;
    arrivedDraft: DraftState;
    fromCurrency: string;
    handPair: number | null;
    intoCurrency: string;
    locale: string;
    official: number | null;
    onChange: (next: NewTransferValues) => void;
    onPick: (id: string) => void;
    onRate: (pair: number) => void;
    onReset: () => void;
    problem: NewTransferProblem | "overdrawn" | null;
    rateDraft: DraftState;
    rateReplaced: number;
    sourceName: string;
    sources: ReturnType<typeof transferAccounts>;
    to: AccountRow;
    values: NewTransferValues;
}) {
    const { ledger } = useDashboard();
    const { add } = useIntlayer("dashboard-goals");
    return (
        <ExchangeField
            amount={{
                code: fromCurrency,
                label: add.amount.value,
                onChange: (text) => onChange(withSent(ledger, values, text, locale)),
                onDraft: amountDraft.report,
                text: values.sentText,
            }}
            error={amountError}
            from={{
                label: add.from.value,
                onPick,
                options: sources.map((row) => ({
                    icon: <AccountTile account={accountLook(row)} size="sm" />,
                    label: row.name,
                    value: row.localId,
                })),
                value: values.fromId,
            }}
            rate={{
                direction: quoteDirection(
                    currencyPerUsd(ledger, fromCurrency, values.dateText),
                    currencyPerUsd(ledger, intoCurrency, values.dateText)
                ),
                edited: values.arrivedByHand,
                error: problem === "rateMissing" ? add.noRate : null,
                officialAmount: amountDraft.pending ? null : arrivalAmount(ledger, values, official, locale),
                officialPair: official,
                officialSource: sourceName,
                onDraft: rateDraft.report,
                onPickSource: () => undefined,
                onRate,
                onReset,
                pair: handPair ?? official,
                replaceKey: rateReplaced,
                sourceCode: fromCurrency,
                sourceLabel: sourceName,
                sourceOptions: [{ label: sourceName, value: "official" }],
                sourceValue: "official",
                targetCode: intoCurrency,
            }}
            result={{
                code: intoCurrency,
                label: add.arrives.value,
                onChange: (text) => onChange(withArrived(ledger, values, text)),
                onDraft: arrivedDraft.report,
                replaceKey: rateReplaced,
                text: values.arrivedText,
                value: amountDraft.pending ? null : arrived,
            }}
            to={{
                label: add.arrives.value,
                onPick: () => undefined,
                options: [
                    {
                        icon: <AccountTile account={to.look} size="sm" />,
                        label: to.name,
                        value: to.id,
                    },
                ],
                value: to.id,
            }}
        />
    );
}

function SeparateTransferFields({
    amountDraft,
    amountError,
    arrived,
    arrivedDraft,
    crossed,
    fromCurrency,
    fromInvalid,
    intoCurrency,
    onAmount,
    onArrived,
    onPick,
    problem,
    sent,
    sources,
    values,
}: {
    amountDraft: DraftState;
    amountError: ReactNode;
    arrived: number | null;
    arrivedDraft: DraftState;
    crossed: boolean;
    fromCurrency: string;
    fromInvalid: boolean;
    intoCurrency: string;
    onAmount: (amount: number | null) => void;
    onArrived: (amount: number | null) => void;
    onPick: (id: string) => void;
    problem: NewTransferProblem | "overdrawn" | null;
    sent: number | null;
    sources: ReturnType<typeof transferAccounts>;
    values: NewTransferValues;
}) {
    const { add, amountRequired } = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    return (
        <>
            <Field className="gap-1.5" data-invalid={fromInvalid ? true : undefined}>
                <FieldLabel>{add.from}</FieldLabel>
                <Select
                    items={sources.map((row) => ({ label: row.name, value: row.localId }))}
                    onValueChange={(next) => next !== null && onPick(next)}
                    value={values.fromId}
                >
                    <SelectTrigger aria-invalid={fromInvalid || undefined} aria-label={add.from.value}>
                        <SelectValue placeholder={add.noSourcePlaceholder.value} />
                    </SelectTrigger>
                    <SelectContent>
                        {sources.map((row) => (
                            <SelectItem className="data-selected:bg-app-fill" key={row.localId} value={row.localId}>
                                <span className="flex w-full min-w-0 items-center justify-between gap-2">
                                    <span className="min-w-0 truncate">{row.name}</span>
                                    <span className="text-muted-foreground text-app-caption font-mono">
                                        {row.currency}
                                    </span>
                                </span>
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {problem === "accounts" ? <FieldError>{add.noSource}</FieldError> : null}
            </Field>
            <GoalMoneyField
                amount={sent}
                currency={fromCurrency}
                error={amountError}
                invalid={Boolean(amountError)}
                label={add.amount}
                onAmount={onAmount}
                onDraft={amountDraft.report}
                requiredMessage={amountRequired({ zero: format(0, fromCurrency) })}
            />
            {crossed ? (
                <GoalMoneyField
                    amount={arrived}
                    currency={intoCurrency}
                    label={add.arrives}
                    onAmount={onArrived}
                    onDraft={arrivedDraft.report}
                    requiredMessage={amountRequired({ zero: format(0, intoCurrency) })}
                />
            ) : null}
        </>
    );
}

function TransferDateField({
    dayText,
    onDay,
    problem,
}: {
    dayText: string;
    onDay: (day: string) => void;
    problem: NewTransferProblem | "overdrawn" | null;
}) {
    const { add } = useIntlayer("dashboard-goals");
    const invalid = problem === "date" || problem === "rateMissing";
    return (
        <Field className="gap-1.5" data-invalid={invalid ? true : undefined}>
            <FieldLabel>{add.date}</FieldLabel>
            <DateField ariaLabel={add.date.value} invalid={invalid} onValue={onDay} value={dayText} />
            {problem === "rateMissing" ? <FieldError>{add.noRate}</FieldError> : null}
        </Field>
    );
}

function AddMoney({
    finalFocus,
    onClose,
    open,
    view,
}: {
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    open: boolean;
    view: GoalView;
}) {
    const { ledger } = useDashboard();
    const committer = useGoalCommitter();
    const copy = useIntlayer("dashboard-goals");
    const { add, cancel, dialog } = copy;
    const format = useGoalMoney();
    const locale = useNumberLocale();
    const formId = useId();
    const amountRef = useRef<HTMLInputElement>(null);
    const once = useSubmitOnce();
    const amountDraft = useAmountDraft();
    const arrivedDraft = useAmountDraft();
    const rateDraft = useAmountDraft();
    const [values, setValues] = useState<NewTransferValues>(() =>
        newTransferValues(ledger, view.account.id, 0, nowMs())
    );
    const [problem, setProblem] = useState<NewTransferProblem | "overdrawn" | null>(null);
    const [rateReplaced, setRateReplaced] = useState(0);
    const rows = useAccountRows();
    const change = (next: NewTransferValues) => {
        setValues(next);
        setProblem(null);
    };
    const sources = transferAccounts(ledger.books).filter((row) => row.localId !== view.account.id);
    const from = rows.find((row) => row.id === values.fromId) ?? null;
    const fromCurrency = from?.currency ?? ledger.currency;
    const intoCurrency = view.account.currency;
    const crossed = fromCurrency !== intoCurrency;
    const sent = values.sentText.trim() === "" ? null : parseAmount(values.sentText, decimalsFor(fromCurrency));
    const arrived =
        values.arrivedText.trim() === "" ? null : parseAmount(values.arrivedText, decimalsFor(intoCurrency));
    const withSender = (amount: number | null) => {
        change(withSent(ledger, values, amount === null ? "" : plainAmount(amount, fromCurrency), locale));
    };
    const withReceiver = (amount: number | null) => {
        change(withArrived(ledger, values, amount === null ? "" : plainAmount(amount, intoCurrency)));
    };
    const rewire = (id: string) => {
        change(rewired(ledger, values, id, view.account.id));
    };
    const input = newTransferInput(ledger, values, "", locale);
    const arriving = input?.toAmount ?? 0;
    const overdrawn = from !== null && from.kind === "asset" && (sent ?? 0) > Math.max(0, from.balance);
    const { after } = afterDeposit(ledger, view, arriving);
    const [dayPart, timePart] = values.dateText.split("T");
    const dayText = dayPart ?? ledger.today;
    const time = timePart ?? "00:00";
    const official = crossed ? marketRate(ledger, fromCurrency, intoCurrency, values.dateText) : null;
    const handPair = handPairOf(values, sent, arrived);
    const sourceName = sourceNameOf(fromCurrency, intoCurrency, add.official.value);
    const combined = crossed && official !== null && from !== null;
    const amountError = amountErrorOf({
        add,
        copy,
        format,
        from,
        fromCurrency,
        overdrawn,
        problem,
    });
    const pending = anyPendingDraft(amountDraft, arrivedDraft, rateDraft);
    const dim = transferDim(amountError, sent, pending, problem);
    const showPreview = problem === null && showTransferPreview(arriving, amountError, view.comparable, pending);
    const fromInvalid = problem === "accounts" || problem === "same-account";
    const submitLabel = submitLabelOf({ add, currency: fromCurrency, dim, format, pending, sent });
    const submit = () => {
        const at = nowMs();
        const current = committer.current();
        const found = newTransferProblem(current, values, locale);
        if (found !== null || overdrawn) {
            setProblem(found ?? "overdrawn");
            return;
        }
        const draft = newTransferInput(current, values, "", locale);
        if (draft === null) {
            setProblem("accounts");
            return;
        }
        if (!once.claim()) {
            return;
        }
        const date = values.dateText === wallText(at, ledger) ? at : wallInstant(values.dateText, ledger);
        const created = createdTransfer(current, crypto.randomUUID(), { ...draft, date: new Date(date) }, at);
        const committed = committer.commit(created, {
            failed: dialog.saveFailed({ name: view.name }).value,
            saved: add.saved({ amount: format(sent ?? 0, fromCurrency), name: view.name }).value,
        });
        if (!committed) {
            once.release();
            return;
        }
        onClose();
    };
    return (
        <GoalDialog
            bodyClassName="min-w-0!"
            finalFocus={finalFocus}
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button className={dim ? "opacity-50" : undefined} form={formId} type="submit" variant="default">
                        {submitLabel}
                    </Button>
                </>
            }
            initialFocus={() => amountRef.current}
            onClose={onClose}
            open={open}
            title={add.title({ name: view.name })}
        >
            <PreviewRow label={add.to}>{view.account.name}</PreviewRow>
            <form
                className="flex min-w-0 flex-col gap-3"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    submit();
                }}
                ref={(form) => {
                    amountRef.current = form?.querySelector<HTMLInputElement>('input[inputmode="decimal"]') ?? null;
                }}
            >
                {combined ? (
                    <CombinedTransferField
                        amountDraft={amountDraft}
                        amountError={amountError}
                        arrived={arrived}
                        arrivedDraft={arrivedDraft}
                        fromCurrency={fromCurrency}
                        handPair={handPair}
                        intoCurrency={intoCurrency}
                        locale={locale}
                        official={official}
                        onChange={change}
                        onPick={rewire}
                        onRate={(pair) => {
                            setRateReplaced((count) => count + 1);
                            change(withRate(ledger, values, pair, locale));
                        }}
                        onReset={() => {
                            rateDraft.report(false);
                            setRateReplaced((count) => count + 1);
                            change(resetRate(ledger, values, locale));
                        }}
                        problem={problem}
                        rateDraft={rateDraft}
                        rateReplaced={rateReplaced}
                        sourceName={sourceName}
                        sources={sources}
                        to={view.account}
                        values={values}
                    />
                ) : (
                    <SeparateTransferFields
                        amountDraft={amountDraft}
                        amountError={amountError}
                        arrived={arrived}
                        arrivedDraft={arrivedDraft}
                        crossed={crossed}
                        fromCurrency={fromCurrency}
                        fromInvalid={fromInvalid}
                        intoCurrency={intoCurrency}
                        onAmount={withSender}
                        onArrived={withReceiver}
                        onPick={rewire}
                        problem={problem}
                        sent={sent}
                        sources={sources}
                        values={values}
                    />
                )}
                <TransferDateField
                    dayText={dayText}
                    onDay={(day) => change(repriced(ledger, { ...values, dateText: `${day}T${time}` }, locale))}
                    problem={problem}
                />
                {showPreview ? <TransferPreview after={after} view={view} /> : null}
                {committer.error ? <FieldError>{committer.error}</FieldError> : null}
            </form>
        </GoalDialog>
    );
}

export function GoalFlowFrame({
    flow,
    onClose,
    onSwitch,
    open,
    opener,
}: {
    flow: GoalFlow | null;
    onClose: () => void;
    onSwitch: (flow: GoalFlow) => void;
    open: boolean;
    opener: () => HTMLElement | null;
}) {
    const { ledger } = useDashboard();
    const rows = useAccountRows();
    const views = goalViews(ledger, rows);
    if (flow === null) {
        return null;
    }
    const view =
        flow.kind === "create" || flow.kind === "unvalued" ? null : views.find((each) => each.id === flow.goalId);
    // The last goal takes the list with it, and one on its way out cannot hold focus.
    const list = "[data-goals-list]:not([data-flow-leaving], [data-flow-leaving] *)";
    const focusBack = () => {
        const held = opener();
        if (held?.isConnected) {
            return held;
        }
        if (flow.kind === "delete") {
            return document.querySelector<HTMLElement>(list) ?? document.querySelector<HTMLElement>("[data-goal-new]");
        }
        const row =
            flow.kind === "create" || flow.kind === "unvalued"
                ? null
                : document.querySelector<HTMLElement>(`[data-recurring-opener="${CSS.escape(flow.goalId)}"]`);
        return (
            row ?? document.querySelector<HTMLElement>("[data-goal-new]") ?? document.querySelector<HTMLElement>(list)
        );
    };
    if (flow.kind === "delete") {
        return view ? <DeleteGoal finalFocus={focusBack} onClose={onClose} open={open} view={view} /> : null;
    }
    if (flow.kind === "create") {
        return (
            <GoalForm
                finalFocus={focusBack}
                key="create"
                onClose={onClose}
                onSwitch={onSwitch}
                open={open}
                view={null}
            />
        );
    }
    if (flow.kind === "unvalued") {
        return (
            <Unvalued
                account={flow.account}
                currency={flow.currency ?? ""}
                finalFocus={focusBack}
                onClose={onClose}
                open={open}
            />
        );
    }
    if (!view) {
        return null;
    }
    if (flow.kind === "edit") {
        return (
            <GoalForm
                finalFocus={focusBack}
                key={`${view.id}-edit`}
                onClose={onClose}
                onSwitch={onSwitch}
                open={open}
                view={view}
            />
        );
    }
    if (flow.kind === "deadline") {
        return (
            <GoalForm
                deadline
                finalFocus={focusBack}
                key={`${view.id}-deadline`}
                onClose={onClose}
                onSwitch={onSwitch}
                open={open}
                view={view}
            />
        );
    }
    if (flow.kind === "add") {
        return <AddMoney finalFocus={focusBack} onClose={onClose} open={open} view={view} />;
    }
    return null;
}
