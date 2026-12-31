import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import Attachment01Icon from "@hugeicons/core-free-icons/Attachment01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { firstAvailableColor } from "@outlayr/money/category-rules";
import { decimalsFor } from "@outlayr/money/currency";
import { useOnChange, useOnMount, useTimers, useWhen } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useId, useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { claimPalette } from "@/components/dashboard/shell/palette-claim";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateTimeField } from "@/components/ui/date-time-field";
import { FeeInput } from "@/components/ui/fee-input";
import { MoneyField } from "@/components/ui/money-field";
import { Pick } from "@/components/ui/pick";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { parseAmount } from "@/lib/account-writes";
import { categoryPush, newCategory } from "@/lib/category-writes";
import { draftAmount } from "@/lib/currency-amount";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { blankValues } from "@/lib/entry-writes";
import type { EntryProblem, EntryValues } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { currencyPerUsd, newTransferValues, transferAccounts } from "@/lib/transfer-create";

import { useCategoryName } from "../home/format";
import { useWide } from "../insights/use-wide";
import { useAddEntry } from "./entry-add";
import { entryMessages, KindTabs, NoteSlot, QUIET_INPUT, useRepeatNames } from "./entry-form-parts";
import { AccountToken, CategoryToken } from "./entry-pane-pickers";
import { PaneShell } from "./entry-pane-shell";
import { PerUsdRateInput } from "./rate-input";
import { sentenceParts } from "./sentence";
import { entryNotices } from "./use-delete";
import { useHandler } from "./use-handler";

const FOCUS = "rounded-app-sm text-start";
const ROW = "border-border flex min-h-11 items-center gap-3 border-b";

function useDraftValues(income: boolean) {
    const { ledger } = useDashboard();
    const [values, setValues] = useState<EntryValues>(() => ({ ...blankValues(ledger, null, Date.now()), income }));
    const [initial, setInitial] = useState(() => JSON.stringify(values));
    const [round, setRound] = useState(0);
    const change = (patch: Partial<EntryValues>) => setValues((current) => ({ ...current, ...patch }));
    const reset = () => {
        const now = Date.now();
        const blank = { ...blankValues(ledger, null, now), income };
        setValues(blank);
        setInitial(JSON.stringify(blank));
        setRound((count) => count + 1);
    };
    return { change, initial, reset, round, values };
}

function messageOf(
    problem: EntryProblem | null,
    form: ReturnType<typeof useIntlayer<"dashboard-transactions">>["form"]
) {
    if (problem === null) {
        return null;
    }
    return entryMessages(form)[problem].value;
}

interface EntryDraftProps {
    initialIncome?: boolean;
    mode: "pane" | "sheet";
    onClose: () => void;
    onCreated: (id: string) => void;
    /** Called once the sheet has slid away, so it can be unmounted. */
    onExited?: () => void;
    open?: boolean;
}

function EntryDraft({ initialIncome = false, mode, onClose, onCreated, onExited, open: shown }: EntryDraftProps) {
    const { ledger, overview } = useDashboard();
    const { open } = useAccountFlows();
    const committer = useLedgerCommitter(entryNotices);
    const numberLocale = useNumberLocale();
    const { add } = useIntlayer("dashboard");
    const { detail, form, newDraft, record } = useIntlayer("dashboard-transactions");
    const discard = useIntlayer("dashboard-review-desk");
    const categoryName = useCategoryName();
    const repeatId = useId();
    const repeatNames = useRepeatNames();
    const addEntry = useAddEntry("form");
    const wide = useWide();
    const { change, initial, reset, round, values } = useDraftValues(initialIncome);
    const amountBox = useRef<HTMLDivElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const [dateInvalid, setDateInvalid] = useState(false);
    const [timeInvalid, setTimeInvalid] = useState(false);
    const [problem, setProblem] = useState<EntryProblem | null>(null);
    const [amountPending, setAmountPending] = useState(false);
    const [feePending, setFeePending] = useState(false);
    const [ratePending, setRatePending] = useState(false);
    const [addAnother, setAddAnother] = useState(false);
    // Set while it asks whether to discard, with where to go after if the palette asked to leave.
    const [leaving, setLeaving] = useState<{ go?: () => void } | null>(null);
    const timers = useTimers();
    const accounts = openAccounts(ledger.books);
    const account = ledger.books.accounts.find((row) => row.localId === values.accountId);
    const category = ledger.books.categories.find((row) => row.localId === values.categoryId);
    const uncategorized = category === undefined;
    const categoryLabel = category
        ? categoryName({ id: category.localId, name: category.name ?? "" })
        : record.chooseCategory.value;
    const accountLabel = account?.name ?? form.none.value;
    const dirty =
        JSON.stringify(values) !== initial || amountPending || feePending || ratePending || dateInvalid || timeInvalid;
    const rates = currencyPerUsd(ledger, values.currency, values.dateText);
    const foreign = values.currency !== ledger.currency && rates === null;

    const changeValue = (patch: Partial<EntryValues>) => {
        change(patch);
        setProblem(null);
    };
    // On its way out it can still be clicked, and a second save would add a second entry.
    const sliding = shown === false;
    const requestCancel = useHandler((go?: () => void) => {
        if (sliding) {
            return;
        }
        if (dirty) {
            setLeaving({ go });
            return;
        }
        onClose();
        go?.();
    });
    useWhen(!sliding, () => claimPalette("leave", requestCancel));
    const focusAmount = () =>
        amountBox.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: mode === "sheet" });
    useOnMount(() => {
        focusAmount();
        return undefined;
    });
    useWhen(shown === true, () => {
        // The sheet's popup takes focus for itself once it opens, so focus the amount a frame after that.
        timers.frame(() => timers.frame(focusAmount));
        return undefined;
    });
    useOnChange([round], () => {
        focusAmount();
        return undefined;
    });

    const createCategory = (name: string) => {
        const current = committer.current();
        const used = new Set(
            current.books.categories.flatMap((row) => (row.deletedAt === null && row.color !== null ? [row.color] : []))
        );
        const made = newCategory(
            current.books.categories,
            {
                color: firstAvailableColor(used),
                emoji: null,
                icon: values.income ? "MoneyBag01" : "Tag01",
                income: values.income,
                name,
                parentId: null,
                preset: null,
            },
            crypto.randomUUID(),
            Date.now()
        );
        committer.commit([categoryPush(made)], { failed: form.saveFailed.value });
        changeValue({ categoryId: made.localId });
    };
    const pickAccount = (accountId: string | null) => {
        const picked = ledger.books.accounts.find((row) => row.localId === accountId);
        const patch: Partial<EntryValues> = { accountId };
        if (picked && !values.currencyByHand) {
            patch.currency = picked.currency;
            patch.rateType = "official";
        }
        changeValue(patch);
    };
    const pickTransfer = () => {
        const from = values.accountId ?? transferAccounts(ledger.books)[0]?.localId;
        open({
            kind: "transfer",
            kinds: true,
            seed: from === undefined ? undefined : newTransferValues(ledger, from, null, Date.now()),
        });
    };
    const changeCurrency = (currency: string) => {
        if (currency === values.currency) {
            return;
        }
        changeValue({
            amountText:
                values.amountText.trim() === ""
                    ? ""
                    : draftAmount(parseAmount(values.amountText, decimalsFor(values.currency)), currency, numberLocale),
            currency,
            currencyByHand: true,
            rateType: "official",
        });
    };
    const submit = () => {
        if (sliding) {
            return;
        }
        if (dateInvalid) {
            setProblem("date");
            return;
        }
        if (timeInvalid) {
            setProblem("time");
            return;
        }
        if (amountPending) {
            setProblem("amount");
            return;
        }
        if (ratePending) {
            setProblem("rate");
            return;
        }
        if (feePending) {
            setProblem("fee");
            return;
        }
        const found = addEntry(values, undefined, (id) => onCreated(id));
        setProblem(found);
        if (found !== null) {
            return;
        }
        if (addAnother) {
            reset();
            setProblem(null);
            setAmountPending(false);
            setFeePending(false);
            setRatePending(false);
            setDateInvalid(false);
            setTimeInvalid(false);
        } else {
            onClose();
        }
    };
    const message = messageOf(problem, form);
    const inUse = [
        ...new Set([ledger.currency, ...overview.balances.accounts.map((row) => row.currency), values.currency]),
    ];
    const codes = [...inUse, ...PICKABLE_CURRENCY_CODES.filter((code) => !inUse.includes(code))];
    const amount =
        values.amountText.trim() === "" ? null : parseAmount(values.amountText, decimalsFor(values.currency));
    const sentenceTemplate = values.income ? detail.incomeSentence.value : detail.expenseSentence.value;
    const sentenceSlots = [
        [
            "category",
            <CategoryToken
                current={values.categoryId}
                income={values.income}
                key="category"
                label={categoryLabel}
                onCreate={createCategory}
                onPick={(categoryId) => changeValue({ categoryId })}
                uncategorized={uncategorized}
            />,
        ],
        [
            "account",
            <AccountToken
                accountId={values.accountId}
                key="account"
                label={accountLabel}
                onCreateAccount={() => open({ kind: "create", type: "bank" })}
                onPick={pickAccount}
            />,
        ],
    ] as const;
    const sentence = sentenceParts(sentenceTemplate).map((part) => {
        if (part.kind === "text") {
            return part.text;
        }
        return sentenceSlots.find(([key]) => key === part.slot)?.[1] ?? null;
    });
    const footer = (
        <>
            <button
                className="text-muted-foreground hover:text-app-ink text-app-label rounded-app-sm inline-flex min-h-6 shrink-0 items-center gap-1.5"
                onClick={() => fileInput.current?.click()}
                type="button"
            >
                <HugeiconsIcon aria-hidden icon={Attachment01Icon} size={16} strokeWidth={1.8} />
                {record.addFile}
            </button>
            <span className="grow" />
            {mode === "pane" ? (
                <label className="text-muted-foreground text-app-label flex shrink-0 items-center gap-2">
                    <Switch checked={addAnother} onCheckedChange={setAddAnother} />
                    {form.addAnother}
                </label>
            ) : null}
            <Button onClick={() => requestCancel()} size="sm" type="button" variant="secondary">
                {record.cancel}
            </Button>
            <Button onClick={submit} size="sm" type="button">
                {add.entry}
            </Button>
        </>
    );
    const fields = (
        <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                submit();
            }}
        >
            <KindTabs
                onPick={(next) => {
                    if (next === "transfer") {
                        pickTransfer();
                        return;
                    }
                    changeValue({ income: next === "income" });
                }}
                transfer
                value={values.income ? "income" : "expense"}
            />
            <div ref={amountBox}>
                <MoneyField
                    className="border-app-tint/50 max-w-none"
                    codes={codes}
                    key={round}
                    label={form.amount.value}
                    onDraft={setAmountPending}
                    onDraftText={(text) => {
                        if (text !== null) {
                            changeValue({ amountText: text });
                        }
                    }}
                    onValueChange={(next) => {
                        changeCurrency(next.code);
                        if (next.code === values.currency) {
                            changeValue({
                                amountText:
                                    next.amount === null ? "" : draftAmount(next.amount, next.code, numberLocale),
                            });
                        }
                    }}
                    value={{ amount, code: values.currency }}
                />
            </div>
            <label className="flex flex-col gap-1.5">
                <span className="text-muted-foreground text-app-label">{form.name}</span>
                <input
                    aria-label={form.name.value}
                    className="border-app-rule bg-app-input text-app-body text-app-ink h-app-control rounded-app-sm w-full min-w-0 border px-3 shadow-(--shadow-app-panel)"
                    onChange={(event) => changeValue({ note: event.target.value })}
                    placeholder={form.name.value}
                    value={values.note}
                />
            </label>
            <p
                className={`${FOCUS} text-app-body text-app-ink flex flex-wrap items-baseline gap-x-1.5 gap-y-1 leading-5`}
            >
                {sentence}
            </p>
            {foreign ? (
                <div className={ROW}>
                    <span className="text-muted-foreground text-app-label min-w-20">{form.rateCustom}</span>
                    <div className="flex min-w-0 flex-1 justify-end">
                        <PerUsdRateInput
                            invalid={problem === "rate" || problem === "rateMissing"}
                            onDraft={setRatePending}
                            onText={(text) =>
                                changeValue({
                                    rateText: text,
                                    rateType: text.trim() === "" ? "official" : "custom",
                                })
                            }
                            text={values.rateText}
                        />
                    </div>
                </div>
            ) : null}
            {problem === "category" || (foreign && values.rateType !== "custom") ? (
                <p className="text-destructive text-app-label" role="alert">
                    {foreign ? form.rateMissing.value : form.categoryRequired.value}
                </p>
            ) : null}
            {accounts.length === 0 ? (
                <p className="border-border text-muted-foreground text-app-label flex flex-wrap items-center gap-2 border-b py-2">
                    <span className="min-w-0 flex-1">{form.noAccountLine}</span>
                    <Button
                        onClick={() => open({ kind: "create", type: "bank" })}
                        size="sm"
                        type="button"
                        variant="link"
                    >
                        {form.createAccount}
                    </Button>
                </p>
            ) : null}
            <DateTimeField
                onDayInvalid={setDateInvalid}
                onInvalid={(invalid) => {
                    setTimeInvalid(invalid);
                    if (!invalid) {
                        setProblem((current) => (current === "time" ? null : current));
                    }
                }}
                onValue={(dateText) => changeValue({ dateText })}
                quiet={false}
                value={values.dateText}
                variant="stacked"
            />
            <div className={ROW}>
                <span className="text-muted-foreground text-app-label min-w-20">{form.note}</span>
                <div className="min-w-0 flex-1">
                    <NoteSlot onChange={(details) => changeValue({ details })} quiet text={values.details} />
                </div>
            </div>
            {values.income || values.accountId === null ? null : (
                <div className={ROW}>
                    <span className="text-muted-foreground text-app-label min-w-20">{form.fee}</span>
                    <div className="min-w-0 flex-1">
                        <FeeInput
                            className={`${QUIET_INPUT} px-0! font-mono tabular-nums`}
                            currency={account?.currency ?? values.currency}
                            invalid={problem === "fee"}
                            onChange={(text) => changeValue({ feeText: text })}
                            onDraft={setFeePending}
                            onWarn={() => setProblem("fee")}
                            placeholder={form.feePlaceholder.value}
                            value={values.feeText}
                        />
                    </div>
                </div>
            )}
            <div className={ROW}>
                <span className="text-muted-foreground text-app-label min-w-20" id={repeatId}>
                    {form.repeat}
                </span>
                <div className="flex min-w-0 flex-1 justify-end">
                    <Pick
                        className="w-auto"
                        labelledBy={repeatId}
                        onPick={(next) => {
                            const recurringType = Number(next);
                            if (!Number.isNaN(recurringType)) {
                                changeValue({ recurringType });
                            }
                        }}
                        options={[
                            { label: repeatNames[0], value: "0" },
                            { label: repeatNames[1], value: "1" },
                            { label: repeatNames[2], value: "2" },
                            { label: repeatNames[3], value: "3" },
                            { label: repeatNames[4], value: "4" },
                        ]}
                        value={String(values.recurringType)}
                    />
                </div>
            </div>
            {message === null ? null : (
                <p className="text-destructive text-app-label" role="alert">
                    {message}
                </p>
            )}
            <input
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) {
                        onClose();
                        open({ accountId: values.accountId ?? undefined, file, kind: "receipt" });
                    }
                }}
                ref={fileInput}
                type="file"
            />
        </form>
    );
    const shell = <PaneShell foot={footer}>{fields}</PaneShell>;
    const dialog = (
        <>
            {mode === "sheet" ? null : (
                <div className="border-border flex min-h-[54px] shrink-0 items-center gap-2 border-b px-5">
                    <span className="text-app-body text-app-ink font-medium">{add.entry}</span>
                    <span className="text-muted-foreground text-app-label ms-auto">{newDraft}</span>
                </div>
            )}
            {shell}
            <ConfirmDialog
                action={discard.discard}
                body={discard.discardBody}
                cancel={discard.keepEditing}
                onAction={() => {
                    setLeaving(null);
                    onClose();
                    leaving?.go?.();
                }}
                onOpenChange={(next) => (next ? undefined : setLeaving(null))}
                open={leaving !== null}
                title={discard.discardTitle}
            />
        </>
    );
    if (mode !== "sheet") {
        return (
            <div className="flex min-h-0 flex-1 flex-col">
                {leaving ? null : <DraftEscape onEscape={() => requestCancel()} />}
                {dialog}
            </div>
        );
    }
    return (
        <Sheet
            onOpenChange={(next, details) => {
                if (next) {
                    return;
                }
                if (sliding || dirty) {
                    details.cancel();
                }
                requestCancel();
            }}
            onOpenChangeComplete={(next) => (next ? undefined : onExited?.())}
            open={shown}
            side={wide ? "right" : "bottom"}
        >
            <SheetContent
                className="flex min-h-0 flex-col"
                palette
                showCloseButton={false}
                size={wide ? "auto" : "full"}
            >
                <div className="border-border flex min-h-[54px] shrink-0 items-center gap-2 border-b px-2">
                    <Button
                        aria-label={detail.hints.close.value}
                        onClick={() => requestCancel()}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowLeft01Icon} size={18} strokeWidth={2} />
                    </Button>
                    <SheetTitle className="text-app-body text-app-ink min-w-0 flex-1 truncate font-medium">
                        {add.entry}
                    </SheetTitle>
                </div>
                {dialog}
            </SheetContent>
        </Sheet>
    );
}

/** Mounted only while it should answer: a disabled registration still collides with the confirm's Escape. */
function DraftEscape({ onEscape }: { onEscape: () => void }) {
    useHotkeys([{ callback: onEscape, hotkey: "Escape" }], { ignoreDefaultPrevented: true });
    return null;
}

export function EntryDraftPane({
    initialIncome,
    onClose,
    onCreated,
}: {
    initialIncome?: boolean;
    onClose: () => void;
    onCreated: (id: string) => void;
}) {
    return <EntryDraft initialIncome={initialIncome} mode="pane" onClose={onClose} onCreated={onCreated} />;
}

export function EntryDraftSheet({ open, ...props }: Omit<EntryDraftProps, "mode">) {
    // A sheet mounted already open has nowhere to slide from.
    const [mounted, setMounted] = useState(false);
    useOnMount(() => {
        setMounted(true);
        return undefined;
    });
    return <EntryDraft {...props} mode="sheet" open={open === true && mounted} />;
}
