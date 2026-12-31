import { decimalsFor } from "@outlayr/money/currency";
import { useId, useState } from "react";
import type { CSSProperties } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { useCategoryOptions } from "@/components/dashboard/transactions/entry-form-parts";
import { Button } from "@/components/ui/button";
import { Pick } from "@/components/ui/pick";
import { parseAmount } from "@/lib/account-writes";
import { blankAccount, blankValues, createdEntry, draftOf, entryProblem } from "@/lib/entry-writes";
import type { EntryProblem } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { track } from "@/lib/launch-analytics";
import { currencyMark } from "@/lib/ledger";

import { Frame, HEADLINE, QUIET, focusOnMount, slotted } from "./chrome";
import { LedgerBand, LedgerPanel } from "./ledger-panel";
import type { ReminderAnswer, SavedDraft } from "./ledger-panel";

const SLOT = "border-app-rule bg-app-input shadow-(--shadow-app-panel) h-11 rounded-app-sm border";
const SLOT_FOCUS = "has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-app-focus";

export function FirstEntry({
    onLater,
    onSaved,
    reminder,
}: {
    onLater: () => void;
    onSaved: (entry: SavedDraft, saved: Promise<boolean>) => void;
    reminder: ReminderAnswer;
}) {
    const { firstEntry } = useIntlayer("dashboard-onboarding");
    const { ledger } = useDashboard();
    const committer = useLedgerCommitter();
    const options = useCategoryOptions(ledger, false);
    const [amountText, setAmountText] = useState("");
    const [categoryId, setCategoryId] = useState<string | null>(null);
    const [savedId, setSavedId] = useState<string | null>(null);
    const [problem, setProblem] = useState<EntryProblem | null>(null);
    const amountId = useId();
    const categoryLabelId = useId();
    const numberLocale = useNumberLocale();
    const account = blankAccount(ledger, null);
    const currency = account?.currency ?? ledger.currency;
    const decimals = decimalsFor(currency);
    const amount = parseAmount(amountText, decimals);
    const ready = amount > 0 && categoryId !== null;
    const blank = (0).toFixed(decimals);
    // Once the ledger shows the saved entry, the draft would count it twice.
    const landed = savedId !== null && ledger.rows.some((row) => row.id === savedId);
    const draft = !landed && (amount > 0 || categoryId !== null) ? { amount, categoryId } : null;
    // SAFETY: `--amount-width` is a valid inline custom property that the width utility reads.
    const amountWidth = { "--amount-width": `${Math.max(amountText.length, blank.length)}ch` } as CSSProperties;

    const save = () => {
        const at = Date.now();
        const current = committer.current();
        const values = { ...blankValues(current, account?.localId ?? null, at), amountText, categoryId };
        const draftRow = { ...draftOf(current, values, null, ""), date: at };
        const found = entryProblem(current, draftRow, null, at);
        setProblem(found);
        if (found === null) {
            const id = crypto.randomUUID();
            const saving = committer.commit(createdEntry(current, id, draftRow, at), {
                failed: firstEntry.failed.value,
            });
            void saving.then((saved) => {
                if (saved) {
                    track({
                        event: "transaction_saved",
                        properties: { mode: "create", source: "onboarding", transaction_type: "expense" },
                    });
                }
            });
            setSavedId(id);
            onSaved({ amount, categoryId, currency, id }, saving);
        }
    };

    const parts = slotted(firstEntry.sentence.value, {
        amount: (
            <span className="inline-flex max-w-full min-w-0 items-center gap-2" key="amount">
                <label className="sr-only" htmlFor={amountId}>
                    {firstEntry.amount}
                </label>
                <label
                    className={`dash-figure flex max-w-full min-w-0 cursor-text items-center px-3 ${SLOT} ${SLOT_FOCUS}`}
                    htmlFor={amountId}
                >
                    <span className={amountText === "" ? "text-muted-foreground" : undefined}>
                        {currencyMark(currency, numberLocale)}
                    </span>
                    <input
                        aria-label={firstEntry.amount.value}
                        autoComplete="off"
                        className="placeholder:text-muted-foreground w-(--amount-width) min-w-0 shrink bg-transparent outline-none"
                        id={amountId}
                        inputMode="decimal"
                        onChange={(event) => {
                            setAmountText(event.target.value);
                            setProblem(null);
                        }}
                        placeholder={blank}
                        ref={focusOnMount}
                        style={amountWidth}
                        value={amountText}
                    />
                </label>
            </span>
        ),
        category: (
            <span className="inline-flex max-w-full min-w-0 items-center gap-2" key="category">
                <span className="sr-only" id={categoryLabelId}>
                    {firstEntry.category}
                </span>
                <Pick
                    className="h-auto min-h-11 w-full min-w-0 py-2 whitespace-normal"
                    contentClassName="max-w-[min(20rem,calc(100vw-2rem))] max-lg:[&_input]:text-app-field!"
                    labelledBy={categoryLabelId}
                    onPick={(next) => {
                        setCategoryId(next);
                        setProblem(null);
                    }}
                    options={options}
                    placeholder={firstEntry.category.value}
                    value={categoryId}
                />
            </span>
        ),
    });
    const tail = parts.at(-1);
    const tailIndex = parts.length - 1;
    // Keep the closing words on the same line as the last control, so a widening field cannot leave them alone.
    const tailJoins = tail !== undefined && !tail.key.startsWith("{") && parts.at(-2)?.key.startsWith("{") === true;

    return (
        <Frame
            band={<LedgerBand currency={ledger.currency} draft={draft} draftCurrency={currency} step="first-entry" />}
            current="first-entry"
            footer={
                <div className="flex items-center gap-2">
                    <Button className="ml-auto" look="panel" onClick={onLater} size="lg" variant="ghost">
                        {firstEntry.later}
                    </Button>
                    <Button className="flex-1 lg:flex-none" disabled={!ready} look="panel" onClick={save} size="lg">
                        {firstEntry.save}
                    </Button>
                </div>
            }
            panel={
                <LedgerPanel
                    currency={ledger.currency}
                    draft={draft}
                    draftCurrency={currency}
                    reminder={reminder}
                    step="first-entry"
                />
            }
        >
            <form
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    if (ready) {
                        save();
                    }
                }}
            >
                <h1 className={`mb-5 ${HEADLINE}`}>{firstEntry.title}</h1>
                <div className="text-app-heading flex flex-wrap items-center gap-x-2 gap-y-2.5" data-flow-group>
                    {parts.map((part, index) => {
                        if (tailJoins && index === tailIndex) {
                            return null;
                        }
                        const { node } = part;
                        if (tailJoins && tail !== undefined && index === tailIndex - 1) {
                            return (
                                <span className="inline-flex max-w-full min-w-0 items-center gap-2" key={index}>
                                    {node}
                                    <span className="shrink-0 whitespace-nowrap">{tail.node}</span>
                                </span>
                            );
                        }
                        return (
                            <span className="max-w-full min-w-0" key={index}>
                                {node}
                            </span>
                        );
                    })}
                </div>
                <p className={`mt-4 ${QUIET}`}>{firstEntry.hint}</p>
                {problem === null ? null : (
                    <p className="text-app-spend text-app-label mt-3" role="alert">
                        {problem === "rateMissing" ? firstEntry.rateMissing : firstEntry.failed}
                    </p>
                )}
            </form>
        </Frame>
    );
}
