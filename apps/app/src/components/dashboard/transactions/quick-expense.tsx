import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Edit02Icon from "@hugeicons/core-free-icons/Edit02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { decimalsFor } from "@outlayr/money/currency";
import { useEventListener, useOnChange, useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Pick } from "@/components/ui/pick";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { blankAccount, blankValues } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays } from "@/lib/ledger";
import { useViewport } from "@/lib/viewport";

import { useIncomingRules } from "../rules/incoming";
import { useAddEntry } from "./entry-add";
import { useCategoryOptions } from "./entry-form-parts";
import { expenseAmount, parseQuickExpense } from "./quick-expense-parser";

export function useQuickExpense(text: string) {
    const { filters, ledger } = useDashboard();
    const locale = useNumberLocale();
    const account = blankAccount(ledger, filters.accounts[0] ?? null);
    const currency = account?.currency ?? ledger.currency;
    const parsed = parseQuickExpense(text, currency, locale);
    return parsed && { ...parsed, accountId: account?.localId ?? null, currency, day: ledger.today };
}

type Draft = NonNullable<ReturnType<typeof useQuickExpense>>;

interface ReviewProps {
    inline?: boolean;
    draft: Draft;
    onSaved: () => void;
    onCancel: () => void;
}

const FIELD = "text-app-label flex min-w-0 flex-col gap-1.5";

export function QuickExpenseReview({ draft, onSaved, onCancel, inline = false }: ReviewProps) {
    const { filters, ledger } = useDashboard();
    const { form, record, quick } = useIntlayer("dashboard-transactions");
    const locale = useNumberLocale();
    const add = useAddEntry();
    const rules = useIncomingRules();
    const accounts = openAccounts(ledger.books);
    const categories = useCategoryOptions(ledger, false);
    const id = useId();
    const nameInput = useRef<HTMLInputElement>(null);
    const [note, setNote] = useState(draft.note);
    const [amountText, setAmountText] = useState(draft.amountText);
    const [accountId, setAccountId] = useState(draft.accountId);
    const [day, setDay] = useState(draft.day);
    const [invalidDate, setInvalidDate] = useState(false);
    const [error, setError] = useState("");
    const [chosenCategory, setCategoryId] = useState<string | null>(null);
    const account = accounts.find((each) => each.localId === accountId);
    const currency = account?.currency ?? ledger.currency;
    const amount = expenseAmount(amountText, currency, locale);
    const rule = rules({ amount: amount ?? 0, details: "", income: false, note: note.trim() });
    const match = categories.find((option) => option.label.toLocaleLowerCase() === note.trim().toLocaleLowerCase());
    const categoryId =
        chosenCategory ??
        rule.categoryId ??
        categories.find((option) => filters.categories.includes(option.value))?.value ??
        match?.value ??
        categories[0]?.value ??
        null;
    useOnChange([note, amountText, accountId, day, categoryId], () => {
        setError("");
    });
    const review = useRef<HTMLFieldSetElement>(null);
    useOnMount(() => {
        if (!inline) {
            nameInput.current?.focus();
        }
    });
    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            const node = review.current;
            node?.addEventListener("keydown", listener);
            return () => node?.removeEventListener("keydown", listener);
        },
        (event: KeyboardEvent) => {
            if (event.key === "Escape" && !event.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                onCancel();
            }
        }
    );
    const valid =
        note.trim() !== "" &&
        amount !== null &&
        !invalidDate &&
        (accountId === null || account !== undefined) &&
        categories.some((each) => each.value === categoryId);
    const save = () => {
        if (!valid || amount === null) {
            return;
        }
        const values = blankValues(ledger, accountId, Date.now());
        const problem = add({
            ...values,
            accountId,
            amountText: amount.toFixed(decimalsFor(currency)),
            categoryId,
            currency,
            dateText: day + values.dateText.slice(10),
            note: note.trim(),
        });
        if (problem !== null) {
            if (problem === "time") {
                setError(form.timeRequired.value);
            } else {
                setError(problem === "rateMissing" ? form.rateMissing.value : form.saveFailed.value);
            }
            return;
        }
        onSaved();
    };
    return (
        <fieldset
            ref={review}
            aria-label={quick.label.value}
            className="ph-no-capture @container flex min-w-0 flex-col gap-3"
            data-motion={inline ? undefined : "dissolve"}
        >
            <div className="grid grid-cols-2 gap-3 @min-[46rem]:grid-cols-5">
                <label className={FIELD}>
                    {form.name}
                    <Input value={note} onChange={(event) => setNote(event.target.value)} ref={nameInput} />
                </label>
                <label className={FIELD}>
                    <span>
                        {form.amount} · {currency}
                    </span>
                    <Input
                        aria-invalid={amount === null}
                        className={
                            inline ? "text-app-spend font-mono font-medium tabular-nums" : "font-mono tabular-nums"
                        }
                        inputMode="decimal"
                        value={amountText}
                        onChange={(event) => setAmountText(event.target.value)}
                    />
                </label>
                <div className={FIELD}>
                    <span id={`${id}-account`}>{form.account}</span>
                    <Pick
                        labelledBy={`${id}-account`}
                        value={accountId ?? "none"}
                        options={[
                            { label: form.none.value, value: "none" },
                            ...accounts.map((each) => ({
                                label: each.name,
                                value: each.localId,
                                secondary: each.currency,
                            })),
                        ]}
                        onPick={(value) => setAccountId(value === "none" ? null : value)}
                    />
                </div>
                <div className={FIELD}>
                    <span id={`${id}-category`}>{form.category}</span>
                    <Pick
                        labelledBy={`${id}-category`}
                        value={categoryId}
                        options={categories}
                        placeholder={record.chooseCategory.value}
                        onPick={setCategoryId}
                    />
                </div>
                <div className={`${FIELD} col-span-2 @min-[46rem]:col-span-1`}>
                    <span id={`${id}-date`}>{form.date}</span>
                    <DateField labelledBy={`${id}-date`} value={day} onValue={setDay} onInvalid={setInvalidDate} />
                </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
                {error || categories.length === 0 ? (
                    <span className="text-app-label text-app-warn me-auto" role="alert">
                        {error || form.categoryRequired}
                    </span>
                ) : null}
                <Button type="button" variant="ghost" onClick={onCancel}>
                    {record.cancel}
                </Button>
                <Button type="button" variant="default" disabled={!valid} onClick={save}>
                    {record.save}
                </Button>
            </div>
        </fieldset>
    );
}

export function QuickExpense({ fresh }: { fresh: boolean }) {
    const { ledger, filters } = useDashboard();
    const { quick, today, yesterday } = useIntlayer("dashboard-transactions");
    const [text, setText] = useState("");
    const [prior, setPrior] = useState(false);
    const [review, setReview] = useState<Draft | null>(null);
    const draft = useQuickExpense(text);
    const phone = useViewport({ below: 40 });
    const input = useRef<HTMLInputElement>(null);
    const timers = useTimers();
    const locale = useNumberLocale();
    const currency = blankAccount(ledger, filters.accounts[0] ?? null)?.currency ?? ledger.currency;
    const decimals = decimalsFor(currency);
    const example = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals }).format(decimals === 0 ? 4 : 4.5);
    const close = () => {
        setReview(null);
        timers.frame(() => input.current?.focus());
    };
    const showReview = () => {
        if (draft !== null) {
            setReview({ ...draft, day: prior ? addDays(ledger.today, -1) : ledger.today });
        }
    };
    return (
        <div
            data-quick-expense=""
            className="bg-card border-app-edge rounded-app-lg ph-no-capture focus-within:outline-app-focus shrink-0 border p-2.5 shadow-(--shadow-app-panel) focus-within:outline-2 focus-within:outline-offset-1"
        >
            {review ? (
                <QuickExpenseReview
                    draft={review}
                    onCancel={close}
                    onSaved={() => {
                        setText("");
                        setPrior(false);
                        close();
                    }}
                />
            ) : (
                <div className="flex min-w-0 items-center gap-1 sm:gap-2.5">
                    <HugeiconsIcon className="mx-1 shrink-0 max-sm:hidden" icon={Edit02Icon} size={16} />
                    <input
                        aria-label={quick.label.value}
                        className="text-app-body placeholder:text-muted-foreground caret-app-tint h-8 min-w-0 flex-1 outline-none"
                        ref={input}
                        placeholder={fresh || phone ? `${quick.coffee.value} ${example}` : quick.placeholder.value}
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                event.stopPropagation();
                                showReview();
                            }
                        }}
                    />
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button type="button" size="sm" variant="outline" />}>
                            {prior ? yesterday : today}
                            <HugeiconsIcon icon={ArrowDown01Icon} size={13} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setPrior(false)}>{today}</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setPrior(true)}>{yesterday}</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                        type="button"
                        size="sm"
                        variant={fresh || draft ? "default" : "outline"}
                        disabled={!draft}
                        onClick={showReview}
                    >
                        {quick.review}
                    </Button>
                </div>
            )}
        </div>
    );
}
