import { toAccountKind } from "@outlayr/money/account-kind";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useId, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { DialogFrame } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { checkedAccount } from "@/lib/account-writes";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";
import type { LedgerBooks } from "@/lib/ledger-books";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { heldBalance } from "./model";

type Account = LedgerBooks["accounts"][number];

function Row({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-center justify-between gap-3 border-b py-1.5 last:border-b-0">
            <span className="text-muted-foreground min-w-0">{label}</span>
            <span className="dash-figure shrink-0 font-mono whitespace-nowrap tabular-nums">{children}</span>
        </div>
    );
}

export function CheckDialog({
    account,
    onClose,
    onExited,
    open,
}: {
    account: Account;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
}) {
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const { flows } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const inputId = useId();
    const { currency, name } = account;
    const has = heldBalance(ledger, account.localId);
    const cash = toAccountKind(account.kind) === "asset" && account.icon === "Wallet01";
    const [different, setDifferent] = useState(false);
    const [negative, setNegative] = useState(has < 0);
    const [amount, setAmount] = useState<number | null>(Math.abs(has));
    const [draft, setDraft] = useState<string | null>(null);
    const amountDraft = useAmountDraft();
    const decimals = decimalsFor(currency);
    const shown = draft ?? (amount === null ? "" : figureText(amount, currency, numberLocale));
    const incomplete = amountDraft.pending;
    const shows = (negative ? -1 : 1) * (amount ?? 0);
    const change = different ? roundMoney(shows - has, decimals) : 0;
    const [focusInput] = useState(() => (node: HTMLInputElement | null) => {
        node?.focus();
        node?.select();
    });

    const save = () => {
        if (different && amountDraft.held.current) {
            return;
        }
        // oxlint-disable-next-line react/purity -- runs on a click, not during render.
        const at = Date.now();
        const adjustment =
            change === 0 ? null : { amount: change, id: crypto.randomUUID(), note: flows.checkNote.value };
        onClose();
        const failed = flows.checkFailed({ name }).value;
        committer.commitWithUndo(
            checkedAccount(committer.current().books, account, adjustment, at),
            change === 0
                ? {
                      detail: flows.checkUnchanged.value,
                      failed,
                      text: flows.checkedToast({ name }).value,
                  }
                : {
                      failed,
                      text: flows.checkedAdjusted({ amount: money(Math.abs(change), currency), name }).value,
                  }
        );
    };

    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const read = readCurrencyAmount(event.target.value, currency, numberLocale);
        if (read === null) {
            // The state did not change, so React would not repaint the refused key away.
            event.target.value = shown;
            return;
        }
        setDraft(read.text);
        amountDraft.report(!read.publish);
        if (read.publish) {
            setAmount(read.amount);
        }
    };

    const paste = (event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData("text");
        if (!carriesLabel(pasted)) {
            return;
        }
        event.preventDefault();
        const pastedAmount = readPastedAmount(pasted, currency, numberLocale);
        if (pastedAmount === null) {
            return;
        }
        setDraft(
            pastedAmount.publish ? draftAmount(pastedAmount.amount ?? 0, currency, numberLocale) : pastedAmount.text
        );
        amountDraft.report(!pastedAmount.publish);
        if (pastedAmount.publish) {
            setAmount(pastedAmount.amount);
        }
    };

    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!amountDraft.held.current && draft === null && amount !== null) {
            setDraft(draftAmount(amount, currency, numberLocale));
        }
    };

    const blur = () => {
        if (amountDraft.held.current) {
            return;
        }
        setDraft(null);
        amountDraft.report(false);
    };

    const back = () => {
        setDraft(null);
        amountDraft.report(false);
        setDifferent(false);
    };

    let body: ReactNode;
    let footer: ReactNode;
    if (different) {
        body = (
            <>
                <Field data-invalid={incomplete || undefined}>
                    <FieldLabel htmlFor={inputId}>{flows.checkShows({ name })}</FieldLabel>
                    <InputGroup>
                        <InputGroupAddon className="text-muted-foreground font-mono">{currency}</InputGroupAddon>
                        <InputGroupInput
                            aria-invalid={incomplete || undefined}
                            autoComplete="off"
                            className="font-mono tabular-nums"
                            id={inputId}
                            inputMode="decimal"
                            onBlur={blur}
                            onChange={typed}
                            onFocus={focus}
                            onPaste={paste}
                            ref={focusInput}
                            spellCheck={false}
                            value={shown}
                        />
                    </InputGroup>
                    {incomplete ? <FieldError>{flows.checkIncomplete}</FieldError> : null}
                </Field>
                <Field className="min-h-8 items-center justify-between gap-3" orientation="horizontal">
                    <FieldLabel id={`${inputId}-negative`}>{flows.negativeBalance}</FieldLabel>
                    <Switch aria-labelledby={`${inputId}-negative`} checked={negative} onCheckedChange={setNegative} />
                </Field>
                <div>
                    <Row label={flows.checkOutlayrHas}>{money(has, currency)}</Row>
                    <Row label={flows.checkAdjustment}>
                        <span
                            className={`${change < 0 ? "text-app-spend" : ""} ${change > 0 ? "text-app-income" : ""}`}
                        >
                            {money(change, currency, "always")}
                        </span>
                    </Row>
                </div>
            </>
        );
        footer = (
            <>
                <Button onClick={back} type="button" variant="secondary">
                    {flows.checkBack}
                </Button>
                <Button
                    onClick={save}
                    style={change === 0 ? undefined : { flexGrow: 2 }}
                    type="button"
                    variant="default"
                >
                    {change === 0
                        ? flows.checkMarkChecked
                        : flows.checkLog({ amount: money(change, currency, "always") })}
                </Button>
            </>
        );
    } else {
        body = (
            <div className="flex flex-col items-center gap-1 py-1 text-center">
                <p className="text-app-body text-app-ink">{cash ? flows.checkCashQuestion : flows.checkQuestion}</p>
                <p className="text-app-figure font-mono font-semibold tabular-nums">{money(has, currency)}</p>
                <p className="text-muted-foreground text-app-label">
                    {cash ? flows.checkCashHint : flows.checkCompare}
                </p>
            </div>
        );
        footer = (
            <>
                <Button onClick={() => setDifferent(true)} type="button" variant="secondary">
                    {flows.checkDifferent}
                </Button>
                <Button onClick={save} type="button" variant="default">
                    {flows.checkMatches}
                </Button>
            </>
        );
    }

    return (
        <DialogFrame
            footer={footer}
            onOpenChange={(next) => (next ? null : onClose())}
            onOpenChangeComplete={(next) => (next ? null : onExited?.())}
            open={open}
            title={flows.checkTitle({ name })}
        >
            {body}
        </DialogFrame>
    );
}
