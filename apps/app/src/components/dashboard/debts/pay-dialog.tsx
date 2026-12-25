import { decimalsFor } from "@outlayr/money/currency";
import { accountBalances } from "@outlayr/money/ledger-view";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ledgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { useDateFormat } from "../home/format";
import { DebtShell } from "./dialog-shell";
import { moveProblems, useMoneyAccounts, useMove, useSettledToast, useWrite } from "./dialog-support";
import type { Move, Problem } from "./dialog-support";
import type { DebtFlow } from "./flow-context";
import type { DebtRow } from "./model";
import { AfterThis, AmountField, DebtForm, MoveFields, NoteField, ProblemLine } from "./money-fields";
import { movedRows } from "./new-debt-write";
import { liveLine } from "./parts";
import type { DebtVerb } from "./writes";

type PayCopy = ReturnType<typeof useIntlayer<"dashboard-debts">>["pay"];

function quickChips(
    pay: PayCopy,
    {
        balance,
        behind,
        decimals,
        perMonth,
    }: { balance: number; behind: number | null; decimals: number; perMonth: number | null }
) {
    const plan = perMonth !== null && perMonth < balance ? { amount: perMonth, id: "plan", label: pay.plan } : null;
    const catchUp =
        perMonth !== null && behind !== null && behind > 0
            ? {
                  amount: Math.min(balance, roundMoney(perMonth + behind, decimals)),
                  id: "behind",
                  label: pay.withBehind,
              }
            : null;
    return [plan, catchUp, { amount: balance, id: "all", label: pay.all }].flatMap((chip) =>
        chip === null ? [] : [chip]
    );
}

export function PayDialog({
    onClose,
    onExited,
    open,
    row,
    start,
}: {
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    row: DebtRow;
    start: number | null;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const { actions, cancel, form, pay, v2 } = useIntlayer("dashboard-debts");
    const titles = useIntlayer("dashboard-debts-dialogs").payTitles;
    const write = useWrite();
    const settledText = useSettledToast();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const formId = useId();
    const amountRef = useRef<HTMLDivElement>(null);
    const accounts = useMoneyAccounts();
    const { account: person, amount: balance } = row;
    const { currency } = person;
    const youOwe = row.standing === "youOwe";
    const verb: DebtVerb = youOwe ? "paidBack" : "gotPaidBack";
    const line = liveLine(row);
    const perMonth = line?.pace?.perMonth ?? null;
    const decimals = decimalsFor(currency);

    const quick = quickChips(pay, { balance, behind: line?.behind ?? null, decimals, perMonth });
    const distinct = [...new Map(quick.map((chip) => [chip.amount, chip])).values()];

    const [typed, setTyped] = useState<number | null>(start ?? distinct[0]?.amount ?? null);
    const [replaced, setReplaced] = useState(0);
    const [note, setNote] = useState("");
    const [tried, setTried] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const [touched, setTouched] = useState(false);
    const [freshOver, setFreshOver] = useState(false);
    const amountDraft = useAmountDraft();
    const amount = typed ?? 0;
    const move = useMove(accounts, currency, amount);
    const resetMove: Move = {
        ...move,
        set: (patch) => {
            setProblem(null);
            move.set(patch);
        },
    };
    const active = distinct.find((chip) => chip.amount === amount) ?? null;

    // A prefilled default follows the balance while nobody has typed; typing wins and is checked at submit.
    useOnChange([balance], ([next]) => {
        if (!touched) {
            setTyped(start === null ? (distinct[0]?.amount ?? null) : next);
            setReplaced((count) => count + 1);
            setFreshOver(false);
        }
        return undefined;
    });
    const problems = {
        amount: !(amount > 0),
        over: amount > balance || freshOver,
        ...moveProblems(move),
    };
    const shown = tried ? problems : null;
    const choose = (next: number) => {
        setTouched(true);
        setFreshOver(false);
        setProblem(null);
        setTyped(next);
        setReplaced((count) => count + 1);
    };
    const submit = (at: number) => {
        setTried(true);
        setProblem(null);
        if (move.dateInvalid.current || Object.values(problems).some(Boolean)) {
            return;
        }
        const books = ledgerBooks(db);
        const balances = accountBalances(
            books,
            ledger.currency,
            ledger.rates,
            { now: ledger.now, offsetAt: ledger.offsetAt },
            ledger.opening
        );
        const liveAccount = balances.accounts.find((each) => each.id === person.id);
        const liveBalance = liveAccount ? Math.abs(liveAccount.balance) : balance;
        // A sync can lower the balance while the dialog is open: never record more than it, or the side flips.
        if (amount > liveBalance) {
            setFreshOver(true);
            return;
        }
        const moved = movedRows(
            { ...ledger, books },
            { amount, at, move, note, person: { currency, id: person.id }, verb }
        );
        if ("problem" in moved) {
            setProblem(moved.problem);
            return;
        }
        const settles = roundMoney(liveBalance - amount, decimals) === 0;
        void write(
            moved.rows,
            settles
                ? settledText(person.name)
                : pay.saved({ amount: money(amount, currency), name: person.name }).value,
            settles
        );
        onClose();
    };
    const dim = (shown !== null && Object.values(shown).some(Boolean)) || typed === null || problem !== null;
    let label: ReactNode = youOwe ? pay.submitEmpty : actions.gotPaidBack;
    if (amount > 0 && !amountDraft.pending) {
        label = youOwe
            ? pay.submit({ amount: money(amount, currency) })
            : v2.gotPaidBackAmount({ amount: money(amount, currency) });
    }
    const detail =
        perMonth !== null && line !== null && line.behind !== null && line.behind > 0
            ? pay.monthDetail({
                  amount: money(perMonth, currency),
                  behind: money(line.behind, currency),
                  month: date.month(ledger.today.slice(0, 7)),
              })
            : undefined;
    return (
        <DebtShell
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="outline">
                        {cancel}
                    </Button>
                    <Button
                        className={dim ? "opacity-50" : undefined}
                        disabled={dim}
                        form={formId}
                        type="submit"
                        variant="default"
                    >
                        {label}
                    </Button>
                </>
            }
            initialFocus={() => amountRef.current?.querySelector<HTMLInputElement>("input") ?? null}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={youOwe ? titles.pay({ name: person.name }) : titles.gotPaidBack({ name: person.name })}
        >
            <DebtForm formId={formId} onSubmit={submit}>
                {distinct.length >= 2 ? (
                    <ToggleGroup
                        aria-label={form.amount.value}
                        className="w-full"
                        onValueChange={(next) => {
                            const picked = distinct.find((chip) => chip.id === next[0]);
                            if (picked) {
                                choose(picked.amount);
                            }
                        }}
                        value={active ? [active.id] : []}
                        variant="segmented"
                    >
                        {distinct.map((chip) => (
                            <ToggleGroupItem
                                className="text-app-label h-auto min-h-8 min-w-0 px-2 py-1.5 wrap-anywhere whitespace-normal"
                                key={chip.id}
                                value={chip.id}
                            >
                                {chip.label({ amount: money(chip.amount, currency) })}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                ) : null}
                <div ref={amountRef}>
                    <AmountField
                        amount={typed}
                        currency={currency}
                        detail={detail}
                        error={shown?.over ? form.amountOver({ amount: money(balance, currency) }) : undefined}
                        invalid={shown !== null && (shown.amount || shown.over)}
                        onAmount={(next) => {
                            setTouched(true);
                            setFreshOver(false);
                            setProblem(null);
                            setTyped(next);
                        }}
                        onDraft={amountDraft.report}
                        replaceKey={replaced}
                    />
                </div>
                <MoveFields
                    accountLabel={youOwe ? form.from.value : form.into.value}
                    move={resetMove}
                    rows={accounts}
                    tried={tried}
                />
                <NoteField onText={setNote} text={note} />
                <AfterThis
                    balance={balance}
                    currency={currency}
                    line={line}
                    move={resetMove}
                    perMonth={perMonth}
                    youOwe={youOwe}
                />
                <ProblemLine problem={problem} />
            </DebtForm>
        </DebtShell>
    );
}

export function SettleDialog({
    onClose,
    onExited,
    onSwitch,
    open,
    row,
}: {
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: DebtFlow) => void;
    open: boolean;
    row: DebtRow;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const { cancel, form, settle } = useIntlayer("dashboard-debts");
    const dialogsCopy = useIntlayer("dashboard-debts-dialogs");
    const write = useWrite();
    const settledText = useSettledToast();
    const { money } = useDisplayFormat();
    const formId = useId();
    const accounts = useMoneyAccounts();
    const { account: person, amount } = row;
    const { currency } = person;
    const youOwe = row.standing === "youOwe";
    const move = useMove(accounts, currency, amount);
    const line = liveLine(row);
    const perMonth = line?.pace?.perMonth ?? null;
    const [tried, setTried] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const resetMove: Move = {
        ...move,
        set: (patch) => {
            setProblem(null);
            move.set(patch);
        },
    };
    const settled = amount === 0;
    // A synced repayment can clear the debt under the dialog: its hidden fields must not keep refusing.
    const problems = settled ? { cross: false, date: false, usd: false } : moveProblems(move);
    const submit = (at: number) => {
        if (settled) {
            onClose();
            return;
        }
        setTried(true);
        setProblem(null);
        if (move.dateInvalid.current || Object.values(problems).some(Boolean)) {
            return;
        }
        const moved = movedRows(
            { ...ledger, books: ledgerBooks(db) },
            {
                amount,
                at,
                move,
                note: "",
                person: { currency, id: person.id },
                verb: youOwe ? "paidBack" : "gotPaidBack",
            }
        );
        if ("problem" in moved) {
            setProblem(moved.problem);
            return;
        }
        void write(moved.rows, settledText(person.name), true);
        onClose();
    };
    const figure = money(amount, currency);
    const dim = tried && (Object.values(problems).some(Boolean) || problem !== null);
    return (
        <DebtShell
            footer={
                settled ? (
                    <Button onClick={onClose} type="button" variant="outline">
                        {dialogsCopy.actions.close}
                    </Button>
                ) : (
                    <>
                        <Button onClick={onClose} type="button" variant="outline">
                            {cancel}
                        </Button>
                        <Button
                            className={dim ? "opacity-50" : undefined}
                            disabled={dim}
                            form={formId}
                            type="submit"
                            variant="default"
                        >
                            {settle.submit({ amount: figure })}
                        </Button>
                    </>
                )
            }
            footerLead={
                settled ? undefined : (
                    <Button
                        onClick={() => onSwitch({ accountId: person.id, kind: "pay" })}
                        type="button"
                        variant="outline"
                    >
                        {settle.another}
                    </Button>
                )
            }
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={settle.title({ name: person.name })}
        >
            <DebtForm formId={formId} onSubmit={submit}>
                <p className="text-app-body text-app-ink text-wrap">
                    {settled
                        ? dialogsCopy.settle.cleared
                        : (youOwe ? settle.bodyYouOwe : settle.bodyOwesYou)({
                              amount: figure,
                              name: person.name,
                          })}
                </p>
                {settled ? null : (
                    <>
                        <MoveFields
                            accountLabel={youOwe ? form.from.value : form.into.value}
                            move={resetMove}
                            rows={accounts}
                            tried={tried}
                        />
                        <AfterThis
                            balance={amount}
                            currency={currency}
                            line={line}
                            move={resetMove}
                            perMonth={perMonth}
                            youOwe={youOwe}
                        />
                    </>
                )}
                <ProblemLine problem={problem} />
            </DebtForm>
        </DebtShell>
    );
}
