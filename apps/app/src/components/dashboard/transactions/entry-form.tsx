import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { decimalsFor, isUsdValued } from "@outlayr/money/currency";
import { accountLook } from "@outlayr/money/ledger-log";
import type { EntryRateType } from "@outlayr/money/rates";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { useLayoutMirror, useOnChange, useOnUnmount } from "@outlayr/shared/lifecycle";
import { Button } from "panelui-web/button";
import { Dialog } from "panelui-web/dialog";
import { Field } from "panelui-web/field";
import { Input } from "panelui-web/input";
import { useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { FlowDialog } from "@/components/dashboard/accounts/fields";
import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import type { AccountFlow } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile, LookTile, MerchantTile } from "@/components/ledger/tiles";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { ExchangeField } from "@/components/ui/exchange-field";
import { FeeInput } from "@/components/ui/fee-input";
import { Pick } from "@/components/ui/pick";
import { parseAmount } from "@/lib/account-writes";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import {
    baseOf,
    blankValues,
    draftOf,
    editedEntry,
    entryProblem,
    entryRateTypes,
    isPlanPurchase,
    logAgainValues,
    previewUsd,
    readFee,
} from "@/lib/entry-writes";
import type { Doc, EntryBase, EntryProblem, EntryValues } from "@/lib/entry-writes";
import { useNumberLocale } from "@/lib/exchange-locale";
import { customPairOf, quoteDirection, RATE_DECIMALS, rateDraft as draftRate } from "@/lib/exchange-quote";
import type { TypedRate } from "@/lib/exchange-quote";
import { money, wallTimeExists } from "@/lib/ledger";
import { recordBooks } from "@/lib/ledger-db";
import { splitProblem } from "@/lib/record-writes";
import { currencyPerUsd, newTransferValues, transferAccounts } from "@/lib/transfer-create";
import { readTyped } from "@/lib/typed-amount";

import { useIncomingRules } from "../rules/incoming";
import { ruleInput, useAddEntry } from "./entry-add";
import {
    DateRow,
    KindTabs,
    merchantOf,
    NoteSlot,
    QUIET_INPUT,
    Slot,
    useCategoryOptions,
    useRepeatNames,
} from "./entry-form-parts";
import { PerUsdRateInput } from "./rate-input";
import { DraftReceipt, FilesLabel, ScanCard } from "./receipt-card";

const REPEATS = [
    RECURRING_TYPE.none,
    RECURRING_TYPE.daily,
    RECURRING_TYPE.weekly,
    RECURRING_TYPE.monthly,
    RECURRING_TYPE.yearly,
] as const;

const NO_ACCOUNT = "none";
/**
 * The fields the Add dialog and the edit drawer share. `onChange` carries a typed change and `onPick` a choice,
 * which a drawer saves at once while it waits for the blur on text.
 */
function feeOfRate({ amountText, currency }: EntryValues, rate: number) {
    const decimals = decimalsFor(currency);
    return roundMoney(parseAmount(amountText, decimals) * rate, decimals);
}

/** Previews read the published amount, so a pending draft leaves them empty rather than showing an old figure. */
const previewOf = (
    pending: boolean,
    crossed: boolean,
    amount: number | null,
    converted: number | null
): number | null => {
    if (pending) {
        return null;
    }
    if (!crossed) {
        return amount;
    }
    return amount === null ? null : converted;
};

const officialAmountOf = (pending: boolean, amount: number | null, pair: number | null): number | null => {
    if (pending || amount === null || pair === null) {
        return null;
    }
    return amount * pair;
};

function EntryExchange({
    accountDisabled = false,
    accountTrigger,
    accounts,
    amountKey,
    amountPending = false,
    autoFocus,
    base,
    codes,
    onAmountDraft,
    onChange,
    onPick,
    onPickCurrency,
    onRateDraft,
    problem,
    values,
}: {
    accountDisabled?: boolean;
    accountTrigger?: RefObject<HTMLButtonElement | null>;
    accounts: readonly Ledger["books"]["accounts"][number][];
    amountKey?: number;
    amountPending?: boolean;
    autoFocus: boolean;
    base?: EntryBase | null;
    codes: readonly string[];
    onAmountDraft?: (pending: boolean) => void;
    onChange: (patch: Partial<EntryValues>) => void;
    onPick: (patch: Partial<EntryValues>) => void;
    onPickCurrency: (currency: string) => void;
    onRateDraft?: (pending: boolean) => void;
    problem: EntryProblem | null;
    values: EntryValues;
}) {
    const { ledger } = useDashboard();
    const { form } = useIntlayer("dashboard-transactions");
    const { locale } = useLocale();
    const numberLocale = useNumberLocale();
    const [rateReplaced, setRateReplaced] = useState(0);
    const [typedRate, setTypedRate] = useState<TypedRate | null>(null);
    const account = accounts.find((row) => row.localId === values.accountId);
    const toCurrency = account?.currency ?? values.currency;
    const crossed = values.currency !== toCurrency;
    const amount =
        values.amountText.trim() === "" ? null : parseAmount(values.amountText, decimalsFor(values.currency));
    const sourceType = values.rateType === "eur_reference" ? "eur_reference" : "official";
    const officialFrom = currencyPerUsd(ledger, values.currency, values.dateText);
    const sourcePerUsd = currencyPerUsd(ledger, values.currency, values.dateText, sourceType);
    const toPerUsd = currencyPerUsd(ledger, toCurrency, values.dateText);
    const officialPair = officialFrom !== null && toPerUsd !== null ? toPerUsd / officialFrom : null;
    const sourcePair = sourcePerUsd !== null && toPerUsd !== null ? toPerUsd / sourcePerUsd : null;
    const customRead = values.rateType === "custom" ? readTyped(values.rateText, RATE_DECIMALS, numberLocale) : null;
    const customFrom = customRead !== null && customRead.publish ? customRead.amount : null;
    const customPair = customPairOf(customFrom, toPerUsd, typedRate, values.rateText);
    // The writer keeps a frozen USD, so the tape previews that same value instead of today's lookup.
    const frozen = previewUsd(ledger, values, base ?? null, numberLocale);
    const converted =
        frozen === null || toPerUsd === null ? null : roundMoney(frozen * toPerUsd, decimalsFor(toCurrency));
    // A draft missing part of its figure publishes nothing, so the preview hides instead of showing the old amount.
    const preview = previewOf(amountPending, crossed, amount, converted);
    const rateTypes = entryRateTypes(values.currency);
    const rateNames: Record<EntryRateType, string> = {
        custom: form.rateCustom.value,
        eur_reference: "EUR (BCV)",
        official: values.currency === "VES" ? "USD (BCV)" : form.rateOfficial.value,
    };
    const currencyOptions = currencyOptionsFor(codes, locale);
    const accountOptions = [
        { label: form.none.value, value: NO_ACCOUNT },
        ...accounts.map((row) => ({
            icon: <AccountTile account={accountLook(row)} size="sm" />,
            label: row.name,
            value: row.localId,
        })),
    ];
    const pickAccount = (id: string) => {
        const accountId = id === NO_ACCOUNT ? null : id;
        const picked = accounts.find((row) => row.localId === accountId);
        onPick(
            !values.currencyByHand && picked
                ? { accountId, currency: picked.currency, rateType: "official" }
                : { accountId }
        );
    };
    const pickRateType = (next: string) => {
        const rateType = rateTypes.find((type) => type === next);
        if (rateType) {
            // Leaving a same-currency custom rate discards its field, so a half-typed draft must not refuse the save.
            if (!crossed && rateType !== "custom") {
                onRateDraft?.(false);
            }
            onPick({ rateType });
        }
    };
    let generalError: ReactNode = null;
    if (problem === "amount") {
        generalError = form.amountRequired;
    }
    if (problem === "split") {
        generalError = form.splitOff;
    }
    let rateError: ReactNode = null;
    if (problem === "rate") {
        rateError = form.rateRequired;
    }
    if (problem === "rateMissing") {
        rateError = form.rateMissing;
    }
    return (
        <div className="min-w-0">
            <ExchangeField
                key={amountKey}
                amount={{
                    autoFocus,
                    code: values.currency,
                    invalid: problem === "amount" || problem === "split",
                    label: form.price.value,
                    onChange: (text) => onChange({ amountText: text }),
                    onDraft: onAmountDraft,
                    text: values.amountText,
                }}
                error={generalError}
                from={{
                    countUnit: "currency",
                    label: form.price.value,
                    onPick: onPickCurrency,
                    options: currencyOptions,
                    value: values.currency,
                }}
                rate={
                    crossed
                        ? {
                              direction: quoteDirection(officialFrom, toPerUsd),
                              edited: values.rateType === "custom",
                              officialAmount: officialAmountOf(amountPending, amount, officialPair),
                              officialPair,
                              officialSource: "BCV",
                              onDraft: onRateDraft,
                              onPickSource: pickRateType,
                              onRate: (next) => {
                                  if (!(next > 0) || toPerUsd === null) {
                                      return;
                                  }
                                  const rateText = draftRate(roundMoney(toPerUsd / next, RATE_DECIMALS), numberLocale);
                                  setTypedRate({ pair: next, text: rateText, toPerUsd });
                                  onChange({ rateText, rateType: "custom" });
                              },
                              onReset: () => {
                                  // The official rate replaces the typed draft, so Save must not stay refused.
                                  onRateDraft?.(false);
                                  setRateReplaced((count) => count + 1);
                                  onPick({ rateText: "", rateType: "official" });
                              },
                              pair: values.rateType === "custom" ? customPair : sourcePair,
                              readOnly: isUsdValued(values.currency),
                              replaceKey: rateReplaced,
                              sourceCode: values.currency,
                              sourceLabel: form.rate.value,
                              sourceOptions: rateTypes.map((type) => ({ label: rateNames[type], value: type })),
                              sourceValue: values.rateType,
                              targetCode: toCurrency,
                              error: rateError,
                          }
                        : null
                }
                result={{ code: toCurrency, label: form.chargedTo.value, muted: !crossed, value: preview }}
                to={{
                    disabled: accountDisabled,
                    label: form.chargedTo.value,
                    onPick: pickAccount,
                    options: accountOptions,
                    triggerRef: accountTrigger,
                    value: values.accountId ?? NO_ACCOUNT,
                }}
            />
            {!crossed && !isUsdValued(values.currency) ? (
                <div className="mt-1 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-3">
                        <Pick
                            align="start"
                            onPick={pickRateType}
                            options={rateTypes.map((type) => ({ label: rateNames[type], value: type }))}
                            quiet
                            value={values.rateType}
                        />
                        {values.rateType === "custom" ? (
                            <PerUsdRateInput
                                invalid={problem === "rate"}
                                onDraft={onRateDraft}
                                onText={(rateText) => onChange({ rateText })}
                                text={values.rateText}
                            />
                        ) : null}
                    </div>
                    {rateError && values.rateType !== "custom" ? (
                        <span className="text-destructive text-app-label text-right" role="alert">
                            {rateError}
                        </span>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

function EntryTile({ imageUrl, name, onEdit }: { imageUrl?: string; name: string; onEdit?: () => void }) {
    const merchant = useIntlayer("dashboard-merchant");
    const tile = <MerchantTile imageUrl={imageUrl} name={name} size="xl" />;
    if (!onEdit) {
        return tile;
    }
    return (
        <button
            aria-label={merchant.edit.value}
            className="focus-visible:ring-ring/30 rounded-app-lg shrink-0 outline-none focus-visible:ring-3"
            onClick={onEdit}
            title={merchant.edit.value}
            type="button"
        >
            {tile}
        </button>
    );
}

function ExtraFields({
    children,
    problem,
    quiet,
    values,
}: {
    children: ReactNode;
    problem: EntryProblem | null;
    quiet: boolean;
    values: EntryValues;
}) {
    const { form } = useIntlayer("dashboard-transactions");
    const { moreFields } = useIntlayer("dashboard-transaction-actions");
    const [expanded, setExpanded] = useState(
        () => values.details !== "" || values.feeText !== "" || values.recurringType !== RECURRING_TYPE.none
    );
    if (quiet) {
        return children;
    }
    return (
        <details
            className="col-span-full border-t"
            onToggle={(event) => setExpanded(event.currentTarget.open)}
            open={expanded || problem === "fee"}
        >
            <summary className="text-app-label cursor-pointer py-3 font-medium">
                {moreFields}
                <span className="text-muted-foreground ms-2 font-normal">
                    {form.repeat} · {form.note}
                </span>
            </summary>
            <div className="grid grid-cols-1 gap-x-3 gap-y-4 pb-2 sm:grid-cols-2">{children}</div>
        </details>
    );
}

function EntryFields({
    accountTrigger,
    amountKey,
    amountPending,
    autoAmountFocus = true,
    base,
    categoryTrigger,
    imageUrl,
    layout,
    onAmountDraft,
    onChange,
    onCreateAccount,
    onDateInvalid,
    onTimeInvalid,
    onEditMerchant,
    onFeeDraft,
    onFeeWarn,
    onPick,
    onRateDraft,
    onTransfer,
    planPurchase = false,
    problem,
    values,
}: {
    accountTrigger?: RefObject<HTMLButtonElement | null>;
    amountKey?: number;
    amountPending?: boolean;
    autoAmountFocus?: boolean;
    base?: EntryBase | null;
    categoryTrigger?: RefObject<HTMLButtonElement | null>;
    imageUrl?: string;
    layout: "dialog" | "drawer";
    onAmountDraft?: (pending: boolean) => void;
    onChange: (patch: Partial<EntryValues>) => void;
    onCreateAccount?: () => void;
    onDateInvalid?: (invalid: boolean) => void;
    onTimeInvalid?: (invalid: boolean) => void;
    onEditMerchant?: () => void;
    onFeeDraft?: (pending: boolean) => void;
    onFeeWarn?: () => void;
    onPick: (patch: Partial<EntryValues>) => void;
    onRateDraft?: (pending: boolean) => void;
    onTransfer?: () => void;
    /** A plan's purchase stays the expense, account and currency its plan was priced from. */
    planPurchase?: boolean;
    problem: EntryProblem | null;
    values: EntryValues;
}) {
    const { ledger, overview } = useDashboard();
    const numberLocale = useNumberLocale();
    const { form } = useIntlayer("dashboard-transactions");
    const { filters } = useIntlayer("dashboard");
    const categoryOptions = useCategoryOptions(ledger, values.income, (row) => <LookTile look={row} size="sm" />);
    const repeatNames = useRepeatNames();
    const quiet = layout === "drawer";
    const accounts = openAccounts(ledger.books);
    const inUse = [...new Set([ledger.currency, ...overview.balances.accounts.map((row) => row.currency)])];
    const category = ledger.books.categories.find((row) => row.localId === values.categoryId);
    const account = ledger.books.accounts.find((row) => row.localId === values.accountId);
    const flip = (income: boolean) =>
        onPick({ categoryId: category?.income === income ? values.categoryId : null, income });
    const kinds = (
        <KindTabs
            disabled={planPurchase}
            onPick={(next) => (next === "transfer" ? onTransfer?.() : flip(next === "income"))}
            transfer={onTransfer !== undefined}
            value={values.income ? "income" : "expense"}
            wide={!quiet}
        />
    );
    const pickCurrency = (currency: string) => {
        if (currency !== values.currency) {
            onPick({
                amountText:
                    values.amountText.trim() === ""
                        ? ""
                        : money(
                              parseAmount(values.amountText, decimalsFor(values.currency)),
                              currency,
                              "auto",
                              true,
                              numberLocale
                          ),
                currency,
                currencyByHand: true,
                rateType: "official",
            });
        }
    };
    const amount = (
        <EntryExchange
            accountDisabled={planPurchase}
            accountTrigger={accountTrigger}
            accounts={[...accounts, ...(account && !accounts.includes(account) ? [account] : [])]}
            amountKey={amountKey}
            amountPending={amountPending}
            autoFocus={autoAmountFocus}
            base={base}
            codes={
                planPurchase
                    ? [values.currency]
                    : [...inUse, ...PICKABLE_CURRENCY_CODES.filter((code) => !inUse.includes(code))]
            }
            onAmountDraft={onAmountDraft}
            onChange={onChange}
            onPick={onPick}
            onPickCurrency={pickCurrency}
            onRateDraft={onRateDraft}
            problem={problem}
            values={values}
        />
    );
    const feeCurrency = account?.currency ?? values.currency;
    const feeRate = readFee(values.feeText, feeCurrency, numberLocale)?.fee?.rate;
    // The percent takes the fee's currency, so a crossed account's preview would name the wrong figure.
    const feeShown =
        feeRate == null || feeCurrency !== values.currency
            ? null
            : money(feeOfRate(values, feeRate), values.currency, "auto", true, numberLocale);
    const name = <Input onChange={(event) => onChange({ note: event.target.value })} value={values.note} />;
    let dateError: ReactNode = null;
    if (problem === "date") {
        dateError = form.dateRequired;
    }
    if (problem === "time") {
        dateError = form.timeRequired;
    }
    return (
        <>
            {quiet ? (
                <div className="flex flex-col gap-3 pb-3">
                    <Field className="flex-row! items-center gap-3">
                        <EntryTile
                            imageUrl={imageUrl}
                            name={values.note || (category?.name ?? "")}
                            onEdit={onEditMerchant}
                        />
                        <Field.Label className="sr-only!">{form.name}</Field.Label>
                        <div className="min-w-0 flex-1">{name}</div>
                    </Field>
                    {kinds}
                    {amount}
                </div>
            ) : (
                <div className="flex flex-col gap-4 pb-4">
                    {kinds}
                    {amount}
                </div>
            )}
            <div className={quiet ? undefined : "grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2"}>
                {quiet ? null : (
                    <Slot label={form.name} quiet={quiet}>
                        {name}
                    </Slot>
                )}
                <Slot error={problem === "category" ? form.categoryRequired : null} label={form.category} quiet={quiet}>
                    <Pick
                        className="h-auto min-h-10 w-full min-w-0 whitespace-normal [&_.truncate]:wrap-anywhere [&_.truncate]:whitespace-normal"
                        invalid={problem === "category"}
                        noun={form.categoryNoun.value}
                        onPick={(categoryId) => onPick({ categoryId })}
                        options={categoryOptions}
                        placeholder={form.none.value}
                        quiet={quiet}
                        searchLabel={filters.searchCategories.value}
                        triggerRef={categoryTrigger}
                        value={values.categoryId}
                    />
                </Slot>
                {accounts.length === 0 && onCreateAccount ? (
                    <p className="border-border text-app-label text-muted-foreground col-span-full flex flex-wrap items-center gap-3 border-y py-2.5">
                        <span className="min-w-0 flex-1">{form.noAccountLine}</span>
                        <Button
                            className="text-app-tint shrink-0"
                            onClick={onCreateAccount}
                            size="sm"
                            type="button"
                            variant="link"
                        >
                            {form.createAccount}
                        </Button>
                    </p>
                ) : null}
                <Slot error={dateError} label={form.date} quiet={quiet}>
                    <DateRow
                        onChange={(dateText) => (quiet ? onPick({ dateText }) : onChange({ dateText }))}
                        onDayInvalid={onDateInvalid}
                        onInvalid={onTimeInvalid}
                        quiet={quiet}
                        text={values.dateText}
                    />
                </Slot>
                <ExtraFields key={amountKey} problem={problem} quiet={quiet} values={values}>
                    {values.income || values.accountId === null ? null : (
                        <Slot label={form.fee} quiet={quiet}>
                            <div className="flex min-w-0 items-center justify-end">
                                {quiet && feeShown ? (
                                    <span className="font-mono font-medium tabular-nums">+{feeShown}</span>
                                ) : null}
                                <FeeInput
                                    className={`font-mono tabular-nums ${quiet ? `${QUIET_INPUT} text-muted-foreground w-14 px-1.5!` : ""}`}
                                    currency={account?.currency ?? values.currency}
                                    invalid={problem === "fee"}
                                    onChange={(text) => onChange({ feeText: text })}
                                    onDraft={onFeeDraft}
                                    onWarn={onFeeWarn}
                                    placeholder={form.feePlaceholder.value}
                                    value={values.feeText}
                                />
                                {quiet && values.feeText.trim() !== "" ? (
                                    <Button
                                        aria-label={form.removeFee.value}
                                        className="text-muted-foreground"
                                        onClick={() => {
                                            onFeeDraft?.(false);
                                            onPick({ feeText: "" });
                                        }}
                                        size="icon-sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        <HugeiconsIcon icon={Cancel01Icon} size={15} />
                                    </Button>
                                ) : null}
                            </div>
                        </Slot>
                    )}
                    <Slot label={form.repeat} quiet={quiet}>
                        <Pick
                            onPick={(next) => {
                                const recurringType = REPEATS.find((type) => String(type) === next);
                                if (recurringType !== undefined) {
                                    onPick({ recurringType });
                                }
                            }}
                            options={REPEATS.map((type) => ({ label: repeatNames[type], value: String(type) }))}
                            quiet={quiet}
                            value={String(values.recurringType)}
                        />
                    </Slot>
                    <NoteSlot onChange={(details) => onChange({ details })} quiet={quiet} text={values.details} />
                </ExtraFields>
            </div>
        </>
    );
}

/** Add entry. It closes at once: the row shows from the local copy, and a push that fails says so in a toast. */
export function EntryDialog({
    flow,
    onClose,
    onSwitch,
}: {
    flow: Extract<AccountFlow, { kind: "entry" }>;
    onClose: () => void;
    onSwitch: (flow: AccountFlow) => void;
}) {
    const { ledger } = useDashboard();
    const { add } = useIntlayer("dashboard");
    const { flows } = useIntlayer("dashboard-accounts");
    const { form } = useIntlayer("dashboard-transactions");
    const numberLocale = useNumberLocale();
    const [values, setValues] = useState(() => {
        if (flow.scanned) {
            return flow.scanned.values;
        }
        if (flow.seed) {
            return flow.seed;
        }
        const source = ledger.books.transactions.find((row) => row.localId === flow.from);
        return source
            ? logAgainValues(ledger, source, Date.now(), numberLocale)
            : {
                  ...blankValues(ledger, flow.accountId ?? null, Date.now()),
                  income: flow.income ?? false,
                  note: flow.note ?? "",
              };
    });
    const [scan, setScan] = useState(flow.scanned ?? null);
    const [problem, setProblem] = useState<EntryProblem | null>(null);
    const dateInvalid = useRef(false);
    const timeInvalid = useRef(false);
    const [round, setRound] = useState(0);
    const amountDraft = useAmountDraft();
    const rateDraft = useAmountDraft();
    const feeDraft = useAmountDraft();
    const formId = useId();
    const addEntry = useAddEntry(flow.seed ? "voice" : "form");
    const ruled = useIncomingRules()(ruleInput(values));
    const filled =
        values.categoryId === null && ruled.categoryId !== null ? { ...values, categoryId: ruled.categoryId } : values;
    const change = (patch: Partial<EntryValues>) => {
        setValues((current) => ({ ...current, ...patch }));
        setProblem(null);
    };
    const submit = (another: boolean) => {
        if (dateInvalid.current) {
            setProblem("date");
            return;
        }
        if (timeInvalid.current) {
            setProblem("time");
            return;
        }
        if (amountDraft.held.current) {
            setProblem("amount");
            return;
        }
        if (rateDraft.held.current) {
            setProblem("rate");
            return;
        }
        if (feeDraft.held.current) {
            setProblem("fee");
            return;
        }
        const found = addEntry(values, scan?.receipt ? JSON.stringify(scan.receipt) : undefined);
        setProblem(found);
        if (found !== null) {
            return;
        }
        if (another) {
            change({ amountText: "", details: "", feeText: "", note: "", recurringType: RECURRING_TYPE.none });
            setScan(null);
            setRound((count) => count + 1);
        } else {
            onClose();
        }
    };
    return (
        <FlowDialog label={add.entry}>
            <Dialog.Body>
                <form
                    id={formId}
                    noValidate
                    onSubmit={(event) => {
                        event.preventDefault();
                        const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
                        submit(submitter instanceof HTMLButtonElement && submitter.name === "addAnother");
                    }}
                >
                    <EntryFields
                        amountKey={round}
                        amountPending={amountDraft.pending}
                        layout="dialog"
                        onAmountDraft={amountDraft.report}
                        onChange={change}
                        onCreateAccount={() => onSwitch({ kind: "create", type: "bank" })}
                        onDateInvalid={(invalid) => {
                            dateInvalid.current = invalid;
                        }}
                        onTimeInvalid={(invalid) => {
                            timeInvalid.current = invalid;
                        }}
                        onFeeDraft={feeDraft.report}
                        onFeeWarn={() => setProblem("fee")}
                        onPick={change}
                        onRateDraft={rateDraft.report}
                        onTransfer={() => {
                            const from = values.accountId ?? transferAccounts(ledger.books)[0]?.localId;
                            onSwitch({
                                kind: "transfer",
                                kinds: true,
                                // A plain transfer from the picked account, even a card, not the Pay card defaults.
                                seed:
                                    from === undefined ? undefined : newTransferValues(ledger, from, null, Date.now()),
                            });
                        }}
                        problem={problem}
                        values={filled}
                    />
                    <section className="mt-2 flex flex-col gap-2">
                        <FilesLabel />
                        {scan ? (
                            <DraftReceipt
                                currency={values.currency}
                                merchant={values.note.trim()}
                                onRemove={() => setScan(null)}
                                receipt={scan.receipt}
                            />
                        ) : (
                            <ScanCard
                                onScan={(file) =>
                                    onSwitch({ accountId: values.accountId ?? undefined, file, kind: "receipt" })
                                }
                            />
                        )}
                    </section>
                </form>
            </Dialog.Body>
            <Dialog.Footer className="max-sm:grid max-sm:grid-cols-1 max-sm:gap-2 max-sm:*:w-full">
                <Button onClick={onClose} variant="secondary">
                    {flows.cancel}
                </Button>
                <Button form={formId} type="submit">
                    {add.entry}
                </Button>
                {/* Enter must keep saving, so this stays after Save in the DOM and moves left in the flex row. */}
                <Button className="order-first" form={formId} name="addAnother" type="submit" variant="secondary">
                    {form.addAnother}
                </Button>
            </Dialog.Footer>
        </FlowDialog>
    );
}

export interface ReviewEditor {
    prepare: () => { draft?: ReturnType<typeof draftOf> } | null;
}

/** The inspector autosaves. The review desk holds the draft until the user reviews it. */
export function EntryEditor({
    accountTrigger,
    autoAmountFocus = true,
    categoryTrigger,
    children,
    doc,
    handleRef,
    imageUrl,
    onDelete,
    onDirtyChange,
    onEditMerchant,
    onLogAgain,
    total,
}: {
    accountTrigger?: RefObject<HTMLButtonElement | null>;
    autoAmountFocus?: boolean;
    categoryTrigger?: RefObject<HTMLButtonElement | null>;
    children?: ReactNode;
    doc: Doc;
    handleRef?: RefObject<ReviewEditor | null>;
    imageUrl?: string;
    onDelete?: () => void;
    onDirtyChange?: (dirty: boolean) => void;
    onEditMerchant?: () => void;
    onLogAgain?: () => void;
    total?: ReactNode;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter();
    const { bulk, form } = useIntlayer("dashboard-transactions");
    const numberLocale = useNumberLocale();
    const [base] = useState<EntryBase>(() => baseOf(ledger, doc, numberLocale));
    const [values, setValues] = useState(base.start);
    const latest = useRef(values);
    const [problem, setProblem] = useState<EntryProblem | null>(null);
    const dateInvalid = useRef(false);
    const timeInvalid = useRef(false);
    const amountDraft = useAmountDraft();
    const rateDraft = useAmountDraft();
    const feeDraft = useAmountDraft();
    const saved = useRef(JSON.stringify(draftOf(ledger, base.start, base, "", numberLocale)));
    // A sync can move the draft key while nothing was typed, so closing checks the typed values before writing.
    const typed = useRef(JSON.stringify(base.start));
    const prepare = (next: EntryValues, closing = false) => {
        if (amountDraft.held.current) {
            if (!closing) {
                setProblem("amount");
            }
            return null;
        }
        if (rateDraft.held.current) {
            if (!closing) {
                setProblem("rate");
            }
            return null;
        }
        if (feeDraft.held.current) {
            if (!closing) {
                setProblem("fee");
            }
            return null;
        }
        const nextText = JSON.stringify(next);
        if (closing && nextText === typed.current) {
            return null;
        }
        const current = committer.current();
        const live = current.books.transactions.find((row) => row.localId === doc.localId);
        if (!live || live.deletedAt !== null) {
            return null;
        }
        const at = Date.now();
        const draft = draftOf(current, next, base, "", numberLocale);
        const key = JSON.stringify(draft);
        const missingTime = next.dateText !== "" && !wallTimeExists(next.dateText, current.offsetAt);
        const found =
            (dateInvalid.current ? "date" : null) ??
            (timeInvalid.current || missingTime ? "time" : null) ??
            entryProblem(current, draft, live, at) ??
            splitProblem(
                recordBooks(db),
                { amount: live.amount, currency: live.currency ?? current.currency, id: live.localId },
                draft
            );
        if (!closing) {
            setProblem(found);
        } else if (found !== null) {
            const messages = {
                amount: form.amountRequired,
                category: form.categoryRequired,
                date: form.dateRequired,
                fee: form.amountRequired,
                rate: form.rateRequired,
                rateMissing: form.rateMissing,
                split: form.splitOff,
                time: form.timeRequired,
            };
            committer.notify({ failed: true, text: messages[found].value });
        }
        if (found !== null) {
            return null;
        }
        const feeNote = form.feeNote({ merchant: merchantOf(current, next) }).value;
        return { at, current, draft: { ...draft, feeNote }, key, live, nextText };
    };
    const save = (next: EntryValues, closing = false) => {
        if (handleRef) {
            return;
        }
        const prepared = prepare(next, closing);
        if (!prepared) {
            return;
        }
        const { at, current, draft, key, live, nextText } = prepared;
        typed.current = nextText;
        if (key === saved.current) {
            return;
        }
        saved.current = key;
        const rows = editedEntry(current, live, draft, at);
        void committer.commit(rows, { failed: form.saveFailed.value }).then((kept) => {
            // Cleared, not restored: the save before this one may have failed too. A repeat send changes nothing.
            if (!kept && saved.current === key) {
                saved.current = "";
                typed.current = "";
            }
        });
    };
    const dirty =
        Boolean(handleRef) &&
        (amountDraft.pending ||
            feeDraft.pending ||
            rateDraft.pending ||
            JSON.stringify(values) !== JSON.stringify(base.start));
    useLayoutMirror([handleRef, prepare, dirty], ([handle, read, changed]) => {
        if (!handle) {
            return undefined;
        }
        handle.current = {
            prepare: () => {
                if (!changed && !dateInvalid.current && !timeInvalid.current) {
                    return {};
                }
                const prepared = read(latest.current);
                return prepared ? { draft: prepared.draft } : null;
            },
        };
        return () => {
            handle.current = null;
        };
    });
    useOnChange([dirty], ([changed]) => {
        onDirtyChange?.(changed);
        return undefined;
    });
    // Esc and J K unmount this with no blur to save on.
    useOnUnmount(() => save(latest.current, true));
    return (
        <>
            <div onBlur={() => save(latest.current)}>
                <EntryFields
                    accountTrigger={accountTrigger}
                    amountPending={amountDraft.pending}
                    autoAmountFocus={autoAmountFocus}
                    base={base}
                    categoryTrigger={categoryTrigger}
                    imageUrl={imageUrl}
                    layout="drawer"
                    onDateInvalid={(invalid) => {
                        dateInvalid.current = invalid;
                    }}
                    onTimeInvalid={(invalid) => {
                        timeInvalid.current = invalid;
                    }}
                    onAmountDraft={amountDraft.report}
                    onEditMerchant={onEditMerchant}
                    onChange={(patch) => {
                        setValues((current) => {
                            const next = { ...current, ...patch };
                            latest.current = next;
                            return next;
                        });
                        setProblem(null);
                    }}
                    onFeeDraft={feeDraft.report}
                    onFeeWarn={() => setProblem("fee")}
                    onPick={(patch) => {
                        const next = { ...latest.current, ...patch };
                        latest.current = next;
                        setValues(next);
                        save(next);
                    }}
                    onRateDraft={rateDraft.report}
                    planPurchase={isPlanPurchase(ledger.books, doc)}
                    problem={problem}
                    values={values}
                />
            </div>
            {children}
            {handleRef ? null : (
                <div className="flex flex-wrap items-center gap-2 py-4">
                    <Button onClick={onLogAgain} size="sm" variant="outline">
                        <HugeiconsIcon icon={Copy01Icon} size={14} />
                        {form.logAgain}
                    </Button>
                    <Button onClick={onDelete} size="sm" variant="outline">
                        <HugeiconsIcon icon={Delete02Icon} size={14} />
                        {bulk.delete}
                    </Button>
                    <span className="text-muted-foreground text-app-label ml-auto">
                        {form.total} <span className="text-foreground font-mono tabular-nums">{total}</span>
                    </span>
                </div>
            )}
        </>
    );
}
