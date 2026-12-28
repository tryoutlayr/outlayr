import { api } from "@outlayr/backend/convex/_generated/api";
import { accountLook } from "@outlayr/money/ledger-log";
import { Button } from "panelui-web/button";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile } from "@/components/ledger/tiles";
import { flowMotion } from "@/components/ui/flow-motion";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useMoneyField } from "@/components/ui/use-money-field";
import { convexClient } from "@/lib/convex";
import { choicesOf, isIncoming, missingAmount, sidesOf } from "@/lib/email-questions";
import type { MoveChoice } from "@/lib/email-questions";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { settleJob } from "@/lib/settle";
import { transferAccounts } from "@/lib/transfer-create";

import { timeOfDay, useDateFormat } from "../home/format";
import type { FoldedRow } from "../home/rows";
import { BankLogo, SourceRow } from "./email-facts";
import { PaneShell, usePaneKeys } from "./entry-pane-shell";
import type { QueueQuestion } from "./review-queue";

const PAYMENT = "payment";

const Section = ({ children, title }: { children: ReactNode; title: ReactNode }) => (
    <section className="mt-6">
        <h3 className="text-app-title pb-1 font-semibold">{title}</h3>
        {children}
    </section>
);

function Option({ children, leading, value }: { children: ReactNode; leading?: ReactNode; value: string }) {
    const id = useId();
    return (
        <label
            className="border-border flex min-h-13 cursor-pointer items-center gap-3 border-b py-2 last:border-b-0"
            htmlFor={id}
        >
            {leading}
            <span className="text-app-body min-w-0 flex-1 font-medium wrap-anywhere">{children}</span>
            <RadioGroupItem id={id} value={value} />
        </label>
    );
}

function AmountField({
    currency,
    hint,
    label,
    onAmount,
    value,
}: {
    currency: string;
    hint: ReactNode;
    label: ReactNode;
    onAmount: (amount: number | null) => void;
    value: number | null;
}) {
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const { blur, focus, paste, shown, typed, warned } = useMoneyField({ amount: value, currency, input, onAmount });
    return (
        <section className="mt-6">
            <label className="text-app-title block pb-2 font-semibold" htmlFor={id}>
                {label}
            </label>
            <InputGroup className="max-w-72 max-sm:max-w-full">
                <InputGroupInput
                    aria-describedby={`${id}-hint`}
                    aria-invalid={warned || undefined}
                    autoComplete="off"
                    className="ph-no-capture font-mono tabular-nums"
                    id={id}
                    inputMode="decimal"
                    onBlur={blur}
                    onChange={typed}
                    onFocus={focus}
                    onPaste={paste}
                    ref={input}
                    value={shown}
                />
                <InputGroupAddon align="inline-end">{currency}</InputGroupAddon>
            </InputGroup>
            <p className="text-app-label text-muted-foreground mt-2 leading-[1.45]" id={`${id}-hint`}>
                {hint}
            </p>
        </section>
    );
}

type Problems = "attached" | "changed" | "currency" | "failed" | "needsAccount" | "needsAmount";

function useAnswer({
    onAnswered,
    onAnswering,
    question,
}: Pick<QueueQuestion, "onAnswered" | "onAnswering" | "question">) {
    const { ledger } = useDashboard();
    const accounts = transferAccounts(ledger.books);
    const incoming = isIncoming(question, ledger);
    const { other, own } = sidesOf(question, incoming);
    const accountOf = (id: string | null) => accounts.find(({ localId }) => localId === id);
    const [ownPick, setOwnPick] = useState<string | null>(null);
    const [picked, setPicked] = useState(() =>
        question.arrived ? (accountOf(other.accountId)?.localId ?? null) : null
    );
    const [typed, setTyped] = useState<{ amount: number | null; currency: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [problem, setProblem] = useState<Problems | null>(null);

    const knownOwn = accountOf(own.accountId)?.localId ?? null;
    const ownId = knownOwn ?? ownPick;
    const choices = choicesOf(question, incoming, ownId, accounts);
    const choice = choiceOf(picked, choices);
    const missing = choice && missingAmount(question, incoming, choice, (id) => accountOf(id)?.currency ?? null, ownId);
    // A figure typed for one currency means nothing in another.
    const amount = missing !== null && typed?.currency === missing.currency ? typed.amount : null;
    const asksOwn = knownOwn === null && (question.entryId === null || choice?.kind === "account");
    const ready = choice !== null && !(asksOwn && ownPick === null) && (missing === null || (amount ?? 0) > 0);

    const answer = () => {
        if (!ready || saving) {
            return;
        }
        setSaving(true);
        setProblem(null);
        onAnswering(question);
        const extra = amount === null ? {} : { amount };
        const isMove = choice.kind === "account" && ownId !== null;
        const [from, to] = isMove && incoming ? [choice.accountId, ownId] : [ownId, isMove ? choice.accountId : null];
        const reply =
            from !== null && to !== null
                ? { ...extra, fromAccountId: from, kind: "move" as const, toAccountId: to }
                : { ...extra, ...(ownId !== null && { accountId: ownId }), kind: "notMove" as const };
        void settleJob(
            async () => {
                const { kind } = await convexClient().mutation(api.emailFiling.answerMove, {
                    answer: reply,
                    id: question.id,
                });
                if (kind === "done") {
                    onAnswered(question, reply.kind);
                    return;
                }
                onAnswering(null);
                setProblem(kind);
            },
            {
                done: () => setSaving(false),
                failed: () => {
                    onAnswering(null);
                    setProblem("failed");
                },
            }
        );
    };
    return {
        accounts,
        amount,
        answer,
        asksOwn,
        choices,
        incoming,
        missing: missing && {
            ...missing,
            leaves: missing.accountId === ownId || incoming,
            name: accountOf(missing.accountId)?.name ?? question.bank,
        },
        other,
        own,
        ownPick,
        pick: (id: string) => {
            setPicked(id);
            setProblem(null);
        },
        pickOwn: setOwnPick,
        picked,
        problem,
        ready,
        saving,
        type: (next: number | null, currency: string) => {
            setTyped({ amount: next, currency });
            setProblem(null);
        },
    };
}

type Answer = ReturnType<typeof useAnswer>;

function choiceOf(picked: string | null, choices: readonly { localId: string }[]): MoveChoice | null {
    if (picked === PAYMENT) {
        return { kind: "payment" };
    }
    return picked !== null && choices.some(({ localId }) => localId === picked)
        ? { accountId: picked, kind: "account" }
        : null;
}

function Who({ answer, bolivares, filed }: { answer: Answer; bolivares: boolean; filed: boolean }) {
    const words = useIntlayer("dashboard-email-review");
    const { choices, incoming, other, pick, picked } = answer;
    const filedWords = incoming
        ? { heading: words.income, moved: words.movedFrom, payment: words.received }
        : { heading: words.expense, moved: words.moved, payment: words.paid };
    const heldWords = { heading: bolivares ? words.whoGot : words.whoGotMoney, payment: words.paidSomeone };
    const { heading, payment } = filed ? filedWords : heldWords;
    const options = choices.map((account) => (
        <Option key={account.localId} leading={<AccountTile account={accountLook(account)} />} value={account.localId}>
            {words.mine({ account: account.name })}
        </Option>
    ));
    const paymentOption = <Option value={PAYMENT}>{payment}</Option>;
    return (
        <Section title={heading}>
            <RadioGroup className="gap-0" onValueChange={(value) => pick(String(value))} value={picked ?? ""}>
                {filed ? paymentOption : null}
                {filed && options.length > 0 ? (
                    <h4 className="text-app-title pt-5 pb-1 font-semibold">{filedWords.moved}</h4>
                ) : null}
                {options}
                {filed ? null : paymentOption}
            </RadioGroup>
            {options.length === 0 && other.currency !== null ? (
                <p className="text-app-label text-muted-foreground mt-2 leading-[1.45]">
                    {words.noAccount({ currency: other.currency })}
                </p>
            ) : null}
        </Section>
    );
}

function Foot({ answer, busy, onSkip }: { answer: Answer; busy: boolean; onSkip: () => void }) {
    const { reviewNext, skip } = useIntlayer("dashboard-review-desk");
    const { ready, saving } = answer;
    return (
        <span className="ms-auto flex shrink-0 items-center gap-2">
            <Button className="text-app-ink" disabled={busy || saving} onClick={onSkip} type="button" variant="ghost">
                {skip}
            </Button>
            <Button
                aria-busy={saving || undefined}
                disabled={busy || saving || !ready}
                onClick={answer.answer}
                type="button"
            >
                {reviewNext}
            </Button>
        </span>
    );
}

/** Asks what only the user knows about a bank email: who got the money, and any figure the email left out. */
export function QuestionPane({
    busy,
    keys,
    onAnswered,
    onAnswering,
    onClose,
    onSkip,
    onStep,
    question,
    row,
}: QueueQuestion & {
    busy: boolean;
    keys: "inline" | "sheet";
    onClose: () => void;
    onSkip: () => void;
    onStep: (by: 1 | -1) => void;
    row: Extract<FoldedRow, { income: boolean }>;
}) {
    const { ledger } = useDashboard();
    const words = useIntlayer("dashboard-email-review");
    const { clockTime, money } = useDisplayFormat();
    const date = useDateFormat();
    const answer = useAnswer({ onAnswered, onAnswering, question });
    usePaneKeys({ active: true, mode: keys, onCategory: undefined, onClose, onDelete: () => undefined, onStep });

    const { accounts, amount, asksOwn, missing, other, own, ownPick, picked, pickOwn, problem, type } = answer;
    const known = own.amount === null ? other : own;
    const shown = known.amount === null || known.currency === null ? null : money(known.amount, known.currency);
    const bolivares = other.currency === "VES" && own.amount === null;
    const filed = question.entryId !== null;
    const ownAccounts = asksOwn ? (
        <Section key="own" title={words.whichLeft}>
            <OwnAccounts accounts={accounts} except={picked} onPick={pickOwn} value={ownPick} />
        </Section>
    ) : null;
    return (
        <PaneShell foot={<Foot answer={answer} busy={busy} onSkip={onSkip} />} tabIndex={-1}>
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <BankLogo bank={question.bank} size="logo" />
                <div className="min-w-0 flex-1 basis-32">
                    <h2 className="text-app-heading text-app-ink font-semibold wrap-anywhere">
                        {bolivares ? words.bolivares : words.transfer}
                    </h2>
                    <div className="text-app-label text-muted-foreground font-mono tabular-nums">
                        {date.full(row.day)} · {clockTime(timeOfDay(row.at, ledger.offsetAt(row.at)))}
                    </div>
                </div>
                {shown === null ? null : (
                    <span className="ph-no-capture text-app-figure sm:text-app-display text-app-ink ms-auto shrink-0 font-mono font-semibold tracking-tight whitespace-nowrap tabular-nums">
                        {shown}
                    </span>
                )}
            </div>
            <div ref={flowMotion}>
                {filed ? null : ownAccounts}
                <Who answer={answer} bolivares={bolivares} filed={filed} key="who" />
                {filed ? ownAccounts : null}
                {missing === null ? null : (
                    <AmountField
                        currency={missing.currency}
                        hint={
                            amount
                                ? words.entered({ amount: money(amount, missing.currency) })
                                : words.onlyShows({
                                      bank: question.bank,
                                      currency: missing.currency,
                                      shown: shown ?? "",
                                  })
                        }
                        key={`amount-${missing.currency}`}
                        label={(missing.leaves ? words.left : words.reached)({ account: missing.name })}
                        onAmount={(next) => type(next, missing.currency)}
                        value={amount}
                    />
                )}
                <p aria-live="polite" className="text-app-warn text-app-label mt-4 empty:hidden" key="problem">
                    {problem === null ? null : words.problems[problem]}
                </p>
                <Section key="email" title={words.fromEmail}>
                    <SourceRow bank={question.bank} date={question.date}>
                        <span className="ph-no-capture font-mono tabular-nums">{shown}</span>
                    </SourceRow>
                </Section>
            </div>
        </PaneShell>
    );
}

function OwnAccounts({
    accounts,
    except,
    onPick,
    value,
}: {
    accounts: ReturnType<typeof transferAccounts>;
    except: string | null;
    onPick: (id: string) => void;
    value: string | null;
}) {
    return (
        <RadioGroup className="gap-0" onValueChange={(next) => onPick(String(next))} value={value ?? ""}>
            {accounts
                .filter(({ localId }) => localId !== except)
                .map((account) => (
                    <Option
                        key={account.localId}
                        leading={<AccountTile account={accountLook(account)} />}
                        value={account.localId}
                    >
                        {account.name}
                    </Option>
                ))}
        </RadioGroup>
    );
}
