import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import UserIcon from "@hugeicons/core-free-icons/UserIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { decimalsFor, isUsdValued } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent, FocusEvent, ReactNode, RefObject } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { CapStatus } from "@/components/dashboard/paywall/cap-copy";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useSubmitGuard } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { SingleCalendar } from "@/components/ui/calendar";
import {
    Combobox,
    ComboboxContent,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxTrigger,
} from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { draftAmount, readCurrencyAmount, readPastedAmount } from "@/lib/currency-amount";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { useNumberLocale } from "@/lib/exchange-locale";
import { figureText } from "@/lib/exchange-quote";
import { carriesLabel } from "@/lib/labelled-amount";
import { addDays, currencyMark, money as ledgerMoney } from "@/lib/ledger";
import { ledgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";
import { cn } from "@/lib/utils";

import { useCategoryOptions } from "../transactions/entry-form-parts";
import { usePhoneDialog } from "./dialog-shell";
import {
    addMonths,
    defaultAccount,
    moveOf,
    moveProblems,
    useAccountCaps,
    useMoneyAccounts,
    useMoveState,
    usePayoffPlanGate,
    useSettledToast,
    useWrite,
} from "./dialog-support";
import type { Move, Problem } from "./dialog-support";
import { matchPerson } from "./fields";
import { useDebtFlows } from "./flow-context";
import type { NewDebtValues, NewVerb, PlanChoice } from "./flow-context";
import type { DebtRow } from "./model";
import { isOnCredit, newDebtWriteRows, planMove, signedByVerb } from "./new-debt-write";
import type { NewDebtEntry } from "./new-debt-write";
import { liveLine, peopleOf, useDebts } from "./parts";

const NONE = "none";
const FRIDAY = 5;
const WEEK = 7;
const USD = "USD";

type Mode = "credit" | "money";

const modeOf = (verb: NewVerb): Mode => (isOnCredit(verb) ? "credit" : "money");
const firstVerb = (mode: Mode): NewVerb => (mode === "credit" ? "bought" : "lent");
const PAIR =
    "border-app-rule flex min-h-[52px] items-center justify-between gap-2.5 border-t text-app-body @max-[32rem]:min-h-[49px]";
const ENDPOINT_FONT =
    "inline-flex min-h-[34px] items-center gap-1 text-start text-app-title font-[550] tracking-[-0.03em] text-app-ink @min-[32rem]:text-[18px]";
const SMALL = "text-app-muted block min-h-4 text-app-caption @min-[32rem]:text-app-label";
const QUICK_BUTTON =
    "border-app-rule text-app-label text-app-ink data-pressed:border-app-ink data-pressed:bg-app-fill data-pressed:text-app-ink hover:bg-app-fill h-[34px] min-w-0 rounded-[7px] border bg-transparent px-2.5 font-medium whitespace-nowrap @max-[32rem]:h-10 @max-[32rem]:px-1 @max-[32rem]:text-app-caption";

function payDays(today: string) {
    const tomorrow = addDays(today, 1);
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    let friday = addDays(today, (FRIDAY - weekday + WEEK) % WEEK || WEEK);
    if (friday === tomorrow) {
        friday = addDays(friday, WEEK);
    }
    let endOfMonth = addDays(addMonths(`${today.slice(0, 8)}01`, 1), -1);
    if (endOfMonth === today) {
        endOfMonth = addDays(addMonths(`${today.slice(0, 8)}01`, 2), -1);
    }
    return { endOfMonth, friday, tomorrow };
}

function useOpener() {
    const opener = useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        if (!from?.isConnected) {
            return null;
        }
        const active = document.activeElement;
        if (active === document.body) {
            return from;
        }
        const surface = active?.closest(
            "[data-slot=dialog-content], [data-slot=drawer-popup], [data-slot=combobox-content]"
        );
        if (surface === null || surface === undefined) {
            return false;
        }
        return from;
    };
    const capture = (event: FocusEvent<HTMLElement>) => {
        const from = event.relatedTarget;
        if (opener.current === null && from instanceof HTMLElement && !event.currentTarget.contains(from)) {
            opener.current = from;
        }
    };
    return { capture, restore };
}

function NewDebtShell({
    children,
    footer,
    initialFocus,
    onClose,
    onExited,
    open,
    title,
}: {
    children: ReactNode;
    footer: ReactNode;
    initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}) {
    const { capture, restore } = useOpener();
    const phone = usePhoneDialog();
    const closeLabel = useIntlayer("dashboard-debts-dialogs").actions.close.value;
    const controls = {
        onOpenChange: (next: boolean) => {
            if (!next) {
                onClose();
            }
        },
        onOpenChangeComplete: (next: boolean) => {
            if (!next) {
                onExited?.();
            }
        },
        open,
    };
    const focus = { finalFocus: restore, initialFocus, onFocusCapture: capture };
    const Title = phone ? DrawerTitle : DialogTitle;
    const stacked = (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-[54px] shrink-0 items-center gap-2 px-[17px] @min-[32rem]:h-[60px] @min-[32rem]:px-7">
                <Title className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold tracking-[-0.01em]">
                    {title}
                </Title>
                <Button
                    aria-label={closeLabel}
                    className="text-app-muted hover:text-app-ink -me-1.5 size-9 shrink-0 @min-[32rem]:size-8"
                    onClick={onClose}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.8} />
                </Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">{children}</div>
            <footer
                className={cn(
                    "border-app-rule bg-app-band flex shrink-0 items-center justify-end gap-2 border-t px-[17px]",
                    "pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] @min-[32rem]:px-7 @min-[32rem]:pt-3.5 @min-[32rem]:pb-3.5",
                    "[&_button]:h-11 [&_button]:min-w-0 [&_button]:rounded-[8px] [&_button]:px-4 [&_button]:text-[15px] [&_button]:font-[550]",
                    "@min-[32rem]:[&_button]:text-app-body @min-[32rem]:[&_button]:h-[38px] @min-[32rem]:[&_button]:px-4"
                )}
            >
                {footer}
            </footer>
        </div>
    );
    if (phone) {
        return (
            <Drawer {...controls} showSwipeHandle swipeDirection="down">
                <DrawerContent
                    {...focus}
                    className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule @container rounded-t-[18px] border-0 [--spacing-app-control:44px]"
                    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Base UI's drawer popup is a div and needs the dialog role.
                    role="dialog"
                    style={{ height: "calc(100dvh - 5.25rem)", maxHeight: "calc(100dvh - 5.25rem)" }}
                >
                    {stacked}
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Dialog {...controls}>
            <DialogContent
                {...focus}
                className={cn(
                    "app-shell ph-no-capture bg-app-group text-app-ink border-app-rule @container fixed top-[68px] left-1/2 z-50 flex max-h-[calc(100dvh-5.5rem)] w-[636px] max-w-[calc(100%-2rem)] -translate-x-1/2 translate-y-0 flex-col gap-0 overflow-hidden rounded-[18px] border p-0 shadow-(--shadow-app-dialog) sm:max-w-[636px]",
                    "transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:transition-none"
                )}
                showCloseButton={false}
            >
                {stacked}
            </DialogContent>
        </Dialog>
    );
}

interface MoneyFieldOptions {
    amount: number | null;
    currency: string;
    input: RefObject<HTMLInputElement | null>;
    onAmount: (amount: number | null) => void;
    onDraft?: (pending: boolean) => void;
    onTouch?: () => void;
    replaceKey?: number;
}

function useMoneyField({ amount, currency, input, onAmount, onDraft, onTouch, replaceKey = 0 }: MoneyFieldOptions) {
    const numberLocale = useNumberLocale();
    const [draft, setDraft] = useState<string | null>(null);
    const [warned, setWarned] = useState(false);
    const held = useRef(false);
    const committed = useRef({ amount, currency });
    const replace = useRef(replaceKey);
    useOnUnmount(() => {
        if (held.current) {
            held.current = false;
            onDraft?.(false);
        }
    });
    useSubmitGuard(input, held, () => {
        setWarned(true);
        input.current?.focus();
    });
    useOnChange([amount, currency, replaceKey], ([nextAmount, nextCurrency, nextKey]) => {
        const replaced = replace.current !== nextKey;
        replace.current = nextKey;
        const last = committed.current;
        if (!replaced && last.amount === nextAmount && last.currency === nextCurrency) {
            return;
        }
        const currencyChanged = last.currency !== nextCurrency;
        committed.current = { amount: nextAmount, currency: nextCurrency };
        if (!replaced && !currencyChanged && held.current) {
            return;
        }
        setDraft(null);
        setWarned(false);
        if (held.current) {
            held.current = false;
            onDraft?.(false);
        }
    });
    const shown = draft ?? (amount === null ? "" : figureText(amount, currency, numberLocale));
    const typed = (event: ChangeEvent<HTMLInputElement>) => {
        const text = event.target.value;
        if (/[-\u2212]/.test(text)) {
            event.target.value = shown;
            return;
        }
        const read = readCurrencyAmount(text, currency, numberLocale);
        if (read === null) {
            event.target.value = shown;
            return;
        }
        onTouch?.();
        setDraft(read.text);
        if (held.current === read.publish) {
            held.current = !read.publish;
            onDraft?.(!read.publish);
        }
        if (read.publish) {
            setWarned(false);
            committed.current = { amount: read.amount, currency };
            onAmount(read.amount);
        }
    };
    const paste = (event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData("text");
        if (!carriesLabel(pasted)) {
            return;
        }
        event.preventDefault();
        onTouch?.();
        if (/[-\u2212]/.test(pasted)) {
            setWarned(true);
            return;
        }
        const pastedAmount = readPastedAmount(pasted, currency, numberLocale);
        if (pastedAmount === null) {
            setWarned(true);
            return;
        }
        const text = pastedAmount.publish
            ? draftAmount(pastedAmount.amount ?? 0, currency, numberLocale)
            : pastedAmount.text;
        setDraft(text);
        if (held.current === pastedAmount.publish) {
            held.current = !pastedAmount.publish;
            onDraft?.(!pastedAmount.publish);
        }
        if (pastedAmount.publish) {
            setWarned(false);
            committed.current = { amount: pastedAmount.amount, currency };
            onAmount(pastedAmount.amount);
        }
    };
    const blur = () => {
        if (held.current) {
            setWarned(true);
            return;
        }
        setDraft(null);
        setWarned(false);
    };
    const focus = (event: FocusEvent<HTMLInputElement>) => {
        event.currentTarget.select();
        if (!held.current && draft === null && amount !== null && amount > 0) {
            setDraft(draftAmount(amount, currency, numberLocale));
        }
    };
    return { blur, focus, numberLocale, paste, shown, typed, warned };
}

function HeroAmount({
    amount,
    canPickCurrency,
    currencies,
    currency,
    error,
    onAmount,
    onCurrency,
    onDraft,
    onTouch,
}: {
    amount: number | null;
    canPickCurrency: boolean;
    currencies: readonly string[];
    currency: string;
    error: ReactNode;
    onAmount: (amount: number | null) => void;
    onCurrency: (currency: string) => void;
    onDraft: (pending: boolean) => void;
    onTouch: () => void;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const { locale } = useLocale();
    const input = useRef<HTMLInputElement>(null);
    const { blur, focus, numberLocale, paste, shown, typed } = useMoneyField({
        amount,
        currency,
        input,
        onAmount,
        onDraft,
        onTouch,
    });
    const placeholder = figureText(0, currency, numberLocale);
    const display = shown === "" ? placeholder : shown;
    const rawMark = currencyMark(currency, numberLocale);
    const mark = /^\p{L}+$/u.test(rawMark) ? `${rawMark}\u00A0` : rawMark;
    const chars = Math.max(display.length, 1);
    const width = `calc(${chars}ch - ${chars * 0.075}em + 0.15em)`;
    const bad = Boolean(error);
    const empty = amount === null || amount <= 0;
    let color = "text-app-ink";
    if (bad) {
        color = "text-app-danger-text";
    } else if (empty) {
        color = "text-app-muted";
    }
    const font = cn(
        "font-mono text-[40px] leading-[1.1] font-medium tracking-[-0.075em] @min-[32rem]:text-[48px]",
        color
    );
    const id = useId();
    const errorId = `${id}-error`;
    return (
        <div className="flex h-[91px] shrink-0 flex-col items-center justify-center pt-1 pb-1 @min-[32rem]:h-[94px] @min-[32rem]:pb-0">
            <InputGroup
                className={cn(
                    "h-auto w-auto max-w-full justify-center gap-4 rounded-none border-0 bg-transparent p-0 shadow-none",
                    "has-[[data-slot=input-group-control]:focus-visible]:border-transparent has-[[data-slot=input-group-control]:focus-visible]:ring-0",
                    "has-[[data-slot][aria-invalid=true]]:border-transparent has-[[data-slot][aria-invalid=true]]:ring-0"
                )}
            >
                <div className={cn("flex min-w-0 items-center", font)}>
                    <span aria-hidden className="shrink-0 select-none">
                        {mark}
                    </span>
                    <InputGroupInput
                        aria-describedby={bad ? errorId : undefined}
                        aria-invalid={bad || undefined}
                        aria-label={form.amount.value}
                        autoComplete="off"
                        className={cn(
                            "h-auto min-w-0 rounded-none border-0 bg-transparent p-0 text-start shadow-none placeholder:opacity-100 focus-visible:ring-0",
                            font,
                            "placeholder:text-app-muted",
                            bad && "placeholder:text-app-danger-text"
                        )}
                        data-amount-input
                        id={id}
                        inputMode="decimal"
                        onBlur={blur}
                        onChange={typed}
                        onFocus={focus}
                        onPaste={paste}
                        placeholder={placeholder}
                        ref={input}
                        size={1}
                        spellCheck={false}
                        style={{ width }}
                        type="text"
                        value={shown}
                    />
                </div>
                <InputGroupAddon align="inline-end" className="h-auto cursor-default p-0">
                    {canPickCurrency ? (
                        <Select
                            items={currencies.map((code) => ({ label: code, value: code }))}
                            onValueChange={(next) => {
                                if (next !== null) {
                                    onCurrency(next);
                                }
                            }}
                            value={currency}
                        >
                            <SelectTrigger
                                aria-label={form.currency.value}
                                className="border-app-rule text-app-label h-[34px] w-auto gap-1 rounded-[7px] border bg-transparent px-2.5 font-medium shadow-none focus-visible:ring-2"
                            >
                                <SelectValue>{(value) => value ?? currency}</SelectValue>
                            </SelectTrigger>
                            <SelectContent align="start" className="border-app-rule w-[206px] rounded-[10px]">
                                {currencyOptionsFor(currencies, locale).map(({ label, value: code }) => (
                                    <SelectItem
                                        className="text-app-body h-[36px] min-h-[36px] gap-2 rounded-[6px] px-2.5 py-0"
                                        key={code}
                                        value={code}
                                    >
                                        <span className="text-app-label font-mono">{code}</span>
                                        <span className="text-app-body">{label}</span>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    ) : (
                        <InputGroupText className="text-app-muted text-app-label font-mono font-medium">
                            {currency}
                        </InputGroupText>
                    )}
                </InputGroupAddon>
            </InputGroup>
            {bad ? (
                <p className="text-app-danger-text text-app-label mt-1 text-center" id={errorId} role="alert">
                    {error}
                </p>
            ) : null}
        </div>
    );
}

function InlineMoneyField({
    amount,
    ariaLabel,
    currency,
    onAmount,
    onDraft,
    replaceKey,
}: {
    amount: number | null;
    ariaLabel: string;
    currency: string;
    onAmount: (amount: number | null) => void;
    onDraft: (pending: boolean) => void;
    replaceKey?: number;
}) {
    const input = useRef<HTMLInputElement>(null);
    const { blur, focus, numberLocale, paste, shown, typed } = useMoneyField({
        amount,
        currency,
        input,
        onAmount,
        onDraft,
        replaceKey,
    });
    const placeholder = figureText(0, currency, numberLocale);
    const display = shown === "" ? placeholder : shown;
    const empty = amount === null || amount <= 0;
    return (
        <div className="border-app-rule flex h-[34px] shrink-0 items-center gap-2 rounded-[7px] border bg-transparent px-2.5">
            <span className="text-app-label text-app-muted font-mono">{currency}</span>
            <Input
                aria-label={ariaLabel}
                autoComplete="off"
                className={cn(
                    "text-app-body h-auto min-w-0 rounded-none border-0 bg-transparent p-0 text-start font-mono font-medium shadow-none placeholder:opacity-100 focus-visible:ring-0",
                    empty ? "text-app-muted placeholder:text-app-muted" : "text-app-ink"
                )}
                data-inline-input
                inputMode="decimal"
                onBlur={blur}
                onChange={typed}
                onFocus={focus}
                onPaste={paste}
                placeholder={placeholder}
                ref={input}
                size={1}
                spellCheck={false}
                style={{ width: `${Math.max(display.length, 1)}ch` }}
                type="text"
                value={shown}
            />
        </div>
    );
}

function RoutePath({ credit, reversed }: { credit: boolean; reversed: boolean }) {
    return (
        <div className="text-app-ink flex h-[26px] items-center justify-between gap-2">
            <HugeiconsIcon aria-hidden icon={credit ? UserIcon : BankIcon} size={18} strokeWidth={1.65} />
            <svg
                aria-hidden
                className={cn(
                    "text-app-muted min-w-0 flex-1 motion-safe:transition-transform motion-safe:duration-[160ms] motion-safe:ease-(--ease-app-dissolve) motion-reduce:transition-none",
                    reversed && "rotate-180"
                )}
                fill="none"
                height="20"
                preserveAspectRatio="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.3"
                viewBox="0 0 300 20"
            >
                <path d="M0 10H298" strokeDasharray={credit ? "4 4" : undefined} />
                <path d="m292 4 6 6-6 6" />
            </svg>
            <HugeiconsIcon aria-hidden icon={UserIcon} size={18} strokeWidth={1.65} />
        </div>
    );
}

function AccountSelect({
    onPick,
    rows,
    value,
}: {
    onPick: (id: string | null) => void;
    rows: readonly AccountRow[];
    value: string | null;
}) {
    const { detail } = useIntlayer("dashboard-debts");
    const { fields } = useIntlayer("dashboard-debts-new");
    const { money } = useDisplayFormat();
    const items = [
        { label: detail.outside.value, value: NONE },
        ...rows.map((row) => ({ label: row.name, value: row.id })),
    ];
    const labelOf = (next: string | null) => {
        if (next === NONE) {
            return detail.outside.value;
        }
        return rows.find((row) => row.id === next)?.name ?? detail.outside.value;
    };
    return (
        <Select
            items={items}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next === NONE ? null : next);
                }
            }}
            value={value ?? NONE}
        >
            <SelectTrigger
                aria-label={fields.account.value}
                className={cn(
                    ENDPOINT_FONT,
                    "border-0 bg-transparent p-0 shadow-none hover:bg-transparent data-popup-open:bg-transparent [&_svg]:size-[14px]"
                )}
            >
                <SelectValue>{(next) => labelOf(next)}</SelectValue>
            </SelectTrigger>
            <SelectContent
                align="start"
                className="border-app-rule w-[275px] max-w-[calc(100vw-2rem)] rounded-[10px]"
                sideOffset={6}
            >
                <SelectItem
                    className="data-selected:bg-app-fill min-h-[42px] rounded-[6px] px-2.5 py-0 [&_svg]:size-[14px]"
                    value={NONE}
                >
                    {detail.outside}
                </SelectItem>
                {rows.map((row) => (
                    <SelectItem
                        className="data-selected:bg-app-fill min-h-[42px] rounded-[6px] px-2.5 py-0"
                        key={row.id}
                        value={row.id}
                    >
                        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="min-w-0 truncate">{row.name}</span>
                            <span className="text-app-caption text-app-muted font-mono font-normal tabular-nums">
                                {money(row.balance, row.currency)}
                            </span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function useFigureMoney() {
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    return (amount: number, currency: string) =>
        Number.isInteger(amount) ? ledgerMoney(amount, currency, "auto", false, numberLocale) : money(amount, currency);
}

interface PersonItem {
    id: string;
    kind: "create" | "person";
    label: string;
    name: string;
    row: DebtRow | null;
}

function PersonPicker({
    invalid,
    onClose,
    onOpen,
    onPick,
    onQuery,
    open,
    people,
    person,
    query,
    shownName,
}: {
    invalid: boolean;
    onClose: () => void;
    onOpen: () => void;
    onPick: (item: PersonItem) => void;
    onQuery: (query: string) => void;
    open: boolean;
    people: readonly DebtRow[];
    person: DebtRow | null;
    query: string;
    shownName: string;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const { fields } = useIntlayer("dashboard-debts-new");
    const trimmed = query.trim();
    const needle = trimmed.toLocaleLowerCase();
    const matches =
        needle === "" ? people : people.filter((row) => row.account.name.toLocaleLowerCase().includes(needle));
    const exact = needle !== "" && people.some((row) => row.account.name.trim().toLocaleLowerCase() === needle);
    const items: PersonItem[] = matches.map((row) => ({
        id: row.account.id,
        kind: "person",
        label: row.account.name,
        name: row.account.name,
        row,
    }));
    if (needle === "") {
        items.push({ id: "create", kind: "create", label: fields.newPerson.value, name: "", row: null });
    } else if (!exact) {
        items.push({
            id: "create",
            kind: "create",
            label: fields.createPerson({ name: trimmed }).value,
            name: trimmed,
            row: null,
        });
    }
    const selected: PersonItem | null = person
        ? {
              id: person.account.id,
              kind: "person",
              label: person.account.name,
              name: person.account.name,
              row: person,
          }
        : null;
    return (
        <Combobox
            autoHighlight
            filter={null}
            inputValue={query}
            isItemEqualToValue={(item, value) =>
                item.kind === value.kind && (item.kind === "create" || item.id === value.id)
            }
            items={items}
            itemToStringLabel={(item) => item.label}
            itemToStringValue={(item) => item.id}
            onInputValueChange={onQuery}
            onOpenChange={(next) => {
                if (next) {
                    onOpen();
                } else {
                    onClose();
                }
            }}
            onValueChange={(next) => {
                if (next !== null && (next.kind === "person" || next.name !== "")) {
                    onPick(next);
                }
            }}
            open={open}
            value={selected}
        >
            <ComboboxTrigger
                aria-invalid={invalid || undefined}
                aria-label={form.name.value}
                render={
                    <Button
                        className={cn(
                            ENDPOINT_FONT,
                            "border-0 bg-transparent p-0 font-[550] shadow-none hover:bg-transparent focus-visible:ring-2 data-popup-open:bg-transparent"
                        )}
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <span className={cn("min-w-0 truncate", shownName.trim() === "" && "text-app-muted font-normal")}>
                    {shownName.trim() === "" ? fields.choosePerson : shownName}
                </span>
            </ComboboxTrigger>
            <ComboboxContent
                align="end"
                className="border-app-rule w-[min(340px,var(--available-width))] min-w-0 gap-0 rounded-[10px] p-0"
                sideOffset={6}
            >
                <ComboboxInput
                    aria-label={fields.searchPeople.value}
                    autoFocus
                    className="border-app-rule rounded-none border-x-0 border-t-0 bg-transparent"
                    placeholder={fields.searchPeople.value}
                    showClear={false}
                    showTrigger={false}
                />
                <ComboboxList className="p-[5px]">
                    {(item: PersonItem) => (
                        <ComboboxItem
                            className={cn(
                                "data-highlighted:bg-app-fill data-selected:bg-app-fill min-h-[42px] gap-2 rounded-[6px] px-2.5 py-1.5",
                                "[&>span]:hidden"
                            )}
                            key={item.id}
                            value={item}
                        >
                            {item.kind === "create" ? (
                                <div className="flex min-w-0 flex-1 flex-col items-start gap-0 text-start">
                                    <span className="flex items-center gap-1.5 font-medium">
                                        <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2} />
                                        {item.label}
                                    </span>
                                    {item.name === "" ? null : (
                                        <span className="text-app-caption text-app-muted font-normal">
                                            {fields.newPerson}
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                                    <span className="min-w-0 truncate">{item.row?.account.name}</span>
                                    {item.row ? <PersonOptionStatus row={item.row} /> : null}
                                </div>
                            )}
                        </ComboboxItem>
                    )}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}

function PersonOptionStatus({ row }: { row: DebtRow }) {
    const { detail, v2 } = useIntlayer("dashboard-debts");
    const { status } = useIntlayer("dashboard-debts-new");
    const { ledger } = useDashboard();
    const figure = useFigureMoney();
    const live = liveLine(row);
    const late = live !== null && live.targetDay < ledger.today;
    let label: ReactNode;
    if (row.standing === "settled") {
        label = detail.settled;
    } else if (row.standing === "owesYou") {
        label = status.owesYou({ amount: figure(row.amount, row.account.currency) });
    } else {
        label = status.youOwe({ amount: figure(row.amount, row.account.currency) });
    }
    return (
        <span className="text-app-caption text-app-muted flex shrink-0 items-center gap-1.5 font-normal">
            {late ? <span className="text-app-danger-text">{v2.late}</span> : null}
            <span>{label}</span>
        </span>
    );
}

function CategorySelect({
    income,
    invalid,
    onPick,
    onTouched,
    value,
}: {
    income: boolean;
    invalid: boolean;
    onPick: (id: string) => void;
    onTouched: () => void;
    value: string | null;
}) {
    const { ledger } = useDashboard();
    const { form } = useIntlayer("dashboard-debts");
    const options = useCategoryOptions(ledger, income);
    const picked = options.find((option) => option.value === value);
    const items = options.map(({ label, value: id }) => ({ label, value: id }));
    return (
        <Select
            items={items}
            onOpenChange={(next) => {
                if (!next) {
                    onTouched();
                }
            }}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next);
                }
            }}
            value={value}
        >
            <SelectTrigger
                aria-invalid={invalid || undefined}
                aria-label={form.category.value}
                className="border-app-rule text-app-body text-app-ink h-[34px] w-auto gap-1 rounded-[7px] bg-transparent px-2.5 shadow-none focus-visible:ring-2 [&_svg]:size-[14px]"
            >
                {picked?.icon}
                <SelectValue placeholder={form.categoryPlaceholder.value} />
            </SelectTrigger>
            <SelectContent
                align="end"
                className="border-app-rule w-[240px] max-w-[calc(100vw-2rem)] rounded-[10px]"
                sideOffset={6}
            >
                {options.map((option) => (
                    <SelectItem
                        className="data-selected:bg-app-fill min-h-[38px] rounded-[6px] px-2.5 py-1"
                        key={option.value}
                        value={option.value}
                    >
                        {option.icon}
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function NoteRow({ note, onNote }: { note: string; onNote: (note: string) => void }) {
    const { form } = useIntlayer("dashboard-debts");
    const id = useId();
    const width = Math.max(note.length, form.optional.value.length, 4) + 1;
    return (
        <div className="flex min-w-0 items-center gap-1.5">
            <HugeiconsIcon
                aria-hidden
                className="text-app-muted shrink-0"
                icon={PencilEdit02Icon}
                size={16}
                strokeWidth={1.65}
            />
            <label className="text-app-body text-app-ink shrink-0" htmlFor={id}>
                {form.note}
            </label>
            <input
                aria-label={form.note.value}
                autoComplete="off"
                className="text-app-body text-app-ink placeholder:text-app-muted h-auto min-w-[4ch] flex-1 border-0 bg-transparent p-0 shadow-none outline-none @max-[32rem]:max-w-[108px]"
                id={id}
                onChange={(event) => onNote(event.target.value)}
                placeholder={form.optional.value}
                spellCheck={false}
                style={{ width: `${width}ch` }}
                type="text"
                value={note}
            />
        </div>
    );
}

function DayPopover({
    align = "start",
    ariaLabel,
    children,
    clearLabel,
    day,
    max,
    min,
    onClear,
    onPick,
    selected,
    triggerClassName,
}: {
    align?: "center" | "end" | "start";
    ariaLabel: string;
    children: ReactNode;
    clearLabel?: string;
    day: string | null;
    max?: string;
    min?: string;
    onClear?: () => void;
    onPick: (day: string) => void;
    selected?: boolean;
    triggerClassName?: string;
}) {
    const { ledger } = useDashboard();
    const [open, setOpen] = useState(false);
    const [month, setMonth] = useState((day ?? ledger.today).slice(0, 7));
    return (
        <Popover
            onOpenChange={(next) => {
                setOpen(next);
                if (next) {
                    setMonth((day ?? ledger.today).slice(0, 7));
                }
            }}
            open={open}
        >
            <PopoverTrigger
                render={
                    <Button
                        aria-label={ariaLabel}
                        className={cn(
                            "border-app-rule text-app-label text-app-ink hover:bg-app-fill data-popup-open:border-app-ink h-[34px] gap-1.5 rounded-[7px] border bg-transparent px-2.5 font-medium shadow-none",
                            selected && "border-app-ink bg-app-fill",
                            triggerClassName
                        )}
                        type="button"
                        variant="ghost"
                    />
                }
            >
                {children}
            </PopoverTrigger>
            <PopoverContent align={align} className="w-fit gap-0 p-0" sideOffset={6}>
                <SingleCalendar
                    focusToken={0}
                    max={max}
                    min={min}
                    month={month}
                    onMonth={setMonth}
                    onPick={(picked) => {
                        onPick(picked);
                        setOpen(false);
                    }}
                    value={day}
                />
                {day === null || onClear === undefined ? null : (
                    <button
                        className="border-app-rule text-app-label text-app-ink hover:bg-app-fill border-t px-3 py-2 text-start"
                        onClick={() => {
                            onClear();
                            setOpen(false);
                        }}
                        type="button"
                    >
                        {clearLabel}
                    </button>
                )}
            </PopoverContent>
        </Popover>
    );
}

function PlanDecision({
    after,
    before,
    currency,
    money,
    onChoice,
    oldDay,
    newDay,
    personName,
    value,
}: {
    after: number;
    before: number;
    currency: string;
    money: (amount: number, currency: string) => string;
    onChoice: (choice: PlanChoice) => void;
    oldDay: string;
    newDay: string;
    personName: string;
    value: PlanChoice | null;
}) {
    const { decision } = useIntlayer("dashboard-debts-new");
    const date = useDateFormat();
    return (
        <div className="border-app-rule flex flex-col gap-3 border-t py-4">
            <p className="text-app-body text-app-ink">
                {decision.lead({
                    name: personName,
                    balance: money(Math.abs(before), currency),
                    date: date.day(oldDay),
                })}{" "}
                <b className="font-semibold">{money(Math.abs(after), currency)}</b>.
            </p>
            <RadioGroup
                aria-label={decision.label.value}
                className="grid grid-cols-2 gap-2"
                onValueChange={(next) => {
                    if (next === "keep" || next === "move") {
                        onChoice(next);
                    }
                }}
                value={value}
            >
                <RadioGroupItem
                    className="group border-app-rule data-checked:border-app-ink data-checked:bg-app-fill text-app-body text-app-ink hover:bg-app-fill h-[38px] min-h-[38px] w-full grid-flow-col items-center justify-start gap-2 rounded-[7px] border bg-transparent px-3 font-medium shadow-none [&_[data-slot=radio-group-indicator]]:hidden"
                    value="keep"
                >
                    <span
                        aria-hidden
                        className="border-app-muted group-data-[checked]:border-app-ink size-[15px] shrink-0 rounded-full border group-data-[checked]:border-[4px]"
                    />
                    {decision.keep({ date: date.day(oldDay) })}
                </RadioGroupItem>
                <RadioGroupItem
                    className="group border-app-rule data-checked:border-app-ink data-checked:bg-app-fill text-app-body text-app-ink hover:bg-app-fill h-[38px] min-h-[38px] w-full grid-flow-col items-center justify-start gap-2 rounded-[7px] border bg-transparent px-3 font-medium shadow-none [&_[data-slot=radio-group-indicator]]:hidden"
                    value="move"
                >
                    <span
                        aria-hidden
                        className="border-app-muted group-data-[checked]:border-app-ink size-[15px] shrink-0 rounded-full border group-data-[checked]:border-[4px]"
                    />
                    {decision.moveTo({ date: date.day(newDay) })}
                </RadioGroupItem>
            </RadioGroup>
        </div>
    );
}

function rateCurrencyOf(currency: string, account: AccountRow | null) {
    if (account === null || account.currency === currency) {
        return currency;
    }
    if (isUsdValued(account.currency)) {
        return currency;
    }
    return isUsdValued(currency) ? account.currency : currency;
}

function AccountSummary({
    account,
    amount,
    move,
    problem,
    verb,
}: {
    account: AccountRow | null;
    amount: number;
    move: Move;
    problem: Problem;
    verb: NewVerb;
}) {
    const { detail } = useIntlayer("dashboard-debts");
    const { status } = useIntlayer("dashboard-debts-new");
    const { money } = useDisplayFormat();
    if (account === null) {
        return status.noTransfer;
    }
    if (problem === null && amount > 0 && move.cross > 0) {
        const nextBalance = roundMoney(account.balance - signedByVerb(verb, move.cross), decimalsFor(account.currency));
        return status.balanceAfter({ amount: money(nextBalance, account.currency) });
    }
    if (problem !== null) {
        return status.unchanged({ amount: money(account.balance, account.currency) });
    }
    return (
        <>
            {detail.balance} {money(account.balance, account.currency)}
        </>
    );
}

function PersonSummary({ person, shownName }: { person: DebtRow | null; shownName: string }) {
    const { detail, v2 } = useIntlayer("dashboard-debts");
    const { fields, status } = useIntlayer("dashboard-debts-new");
    const { ledger } = useDashboard();
    const figure = useFigureMoney();
    if (shownName.trim() === "") {
        return null;
    }
    if (person === null) {
        return fields.newPerson;
    }
    const live = liveLine(person);
    const late = live !== null && live.targetDay < ledger.today;
    let label: ReactNode;
    if (person.standing === "settled") {
        label = detail.settled;
    } else if (person.standing === "owesYou") {
        label = status.owesYou({ amount: figure(person.amount, person.account.currency) });
    } else {
        label = status.youOwe({ amount: figure(person.amount, person.account.currency) });
    }
    return (
        <>
            {late ? <span className="text-app-danger-text">{v2.late}</span> : null}
            {late ? " · " : null}
            {label}
        </>
    );
}

function RateFields({
    account,
    crossReplaced,
    edited,
    move,
    onDraft,
}: {
    account: AccountRow | null;
    crossReplaced: number;
    edited: () => void;
    move: Move;
    onDraft: (pending: boolean) => void;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const { rate } = useIntlayer("dashboard-debts-new");
    const date = useDateFormat();
    if (move.needsUsd) {
        const valid = (move.usd ?? 0) > 0;
        return (
            <div className={PAIR}>
                <span className={cn(valid ? undefined : "text-app-danger-text")}>
                    {valid
                        ? form.inCurrency({ currency: USD })
                        : rate.missing({ date: date.day(move.state.day), currency: USD })}
                </span>
                <InlineMoneyField
                    amount={move.usd ?? null}
                    ariaLabel={form.inCurrency({ currency: USD }).value}
                    currency={USD}
                    onAmount={(next) => {
                        move.set({ usd: next });
                        edited();
                    }}
                    onDraft={onDraft}
                />
            </div>
        );
    }
    if (!move.crossed || account === null) {
        return null;
    }
    const valid = move.cross > 0;
    const missingRate = !move.crossByHand && !valid;
    let label: ReactNode;
    if (valid) {
        label = form.inCurrency({ currency: account.currency });
    } else if (missingRate) {
        label = rate.missing({ date: date.day(move.state.day), currency: account.currency });
    } else {
        label = form.inCurrencyRequired({ currency: account.currency });
    }
    return (
        <div className={PAIR}>
            <span className={cn(valid ? undefined : "text-app-danger-text")}>{label}</span>
            <InlineMoneyField
                amount={move.crossAmount}
                ariaLabel={form.inCurrency({ currency: account.currency }).value}
                currency={account.currency}
                onAmount={(next) => {
                    move.set({ cross: next });
                    edited();
                }}
                onDraft={onDraft}
                replaceKey={crossReplaced}
            />
        </div>
    );
}

function buildReadback({
    account,
    after,
    amount,
    copy,
    currency,
    date,
    figure,
    moveInfo,
    name,
    onCredit,
    person,
    planChoice,
    planDay,
    verb,
}: {
    account: AccountRow | null;
    after: number;
    amount: number;
    copy: ReturnType<typeof useIntlayer<"dashboard-debts-new">>["readback"];
    currency: string;
    date: ReturnType<typeof useDateFormat>;
    figure: (amount: number, currency: string) => string;
    moveInfo: { newDay: string; oldDay: string } | null;
    name: string;
    onCredit: boolean;
    person: DebtRow | null;
    planChoice: PlanChoice | null;
    planDay: string | null;
    verb: NewVerb;
}) {
    const amountFigure = figure(amount, currency);
    const nameText = person?.account.name ?? name;
    const accountName = account?.name ?? null;
    let base: string;
    if (verb === "lent") {
        base = accountName
            ? copy.lentFrom({ amount: amountFigure, name: nameText, account: accountName }).value
            : copy.lentTo({ amount: amountFigure, name: nameText }).value;
    } else if (verb === "borrowed") {
        base = accountName
            ? copy.borrowedInto({ amount: amountFigure, name: nameText, account: accountName }).value
            : copy.borrowedFrom({ amount: amountFigure, name: nameText }).value;
    } else if (verb === "bought") {
        base = copy.boughtOnCredit({ amount: amountFigure, name: nameText }).value;
    } else {
        base = copy.soldOnCredit({ amount: amountFigure, name: nameText }).value;
    }
    // A settled balance writes no plan, so the readback names no date.
    if (after === 0 || (moveInfo !== null && planChoice === null)) {
        return `${base}.`;
    }
    const parts = [base];
    if (onCredit) {
        if (moveInfo !== null && planChoice === "keep") {
            parts.push(copy.planStays({ date: date.day(moveInfo.oldDay) }).value);
        } else if (moveInfo !== null && planChoice === "move") {
            parts.push(
                copy.fullDue({ amount: figure(Math.abs(after), currency), date: date.day(moveInfo.newDay) }).value
            );
        } else if (planDay !== null) {
            parts.push(copy.due({ date: date.day(planDay) }).value);
        }
        return `${parts.join(", ")}.`;
    }
    if (person !== null && liveLine(person) !== null) {
        parts.push(copy.balanceTo({ amount: figure(Math.abs(after), currency) }).value);
    }
    if (moveInfo !== null && planChoice === "keep") {
        parts.push(copy.planStays({ date: date.day(moveInfo.oldDay) }).value);
    } else if (planDay !== null) {
        parts.push(copy.backBy({ date: date.day(planDay) }).value);
    }
    return `${parts.join(", ")}.`;
}

function ModesTabs({ onChange, value }: { onChange: (next: string) => void; value: Mode }) {
    const { modes, title } = useIntlayer("dashboard-debts-new");
    return (
        <Tabs aria-label={title.value} className="shrink-0 gap-0" onValueChange={onChange} value={value}>
            <TabsList
                className="border-app-rule w-full gap-0 rounded-none border-b bg-transparent p-0 group-data-horizontal/tabs:h-[42px]"
                indicatorClassName="bg-app-tint"
                underline="flush"
                variant="line"
            >
                <TabsTrigger
                    className="text-app-muted data-active:text-app-ink hover:text-app-ink text-app-body h-[42px] flex-1 rounded-none px-0 font-medium"
                    value="money"
                >
                    {modes.money}
                </TabsTrigger>
                <TabsTrigger
                    className="text-app-muted data-active:text-app-ink hover:text-app-ink text-app-body h-[42px] flex-1 rounded-none px-0 font-medium"
                    value="credit"
                >
                    {modes.credit}
                </TabsTrigger>
            </TabsList>
        </Tabs>
    );
}

function VerbControl({
    onCredit,
    onChange,
    verb,
}: {
    onCredit: boolean;
    onChange: (next: NewVerb) => void;
    verb: NewVerb;
}) {
    const { title, verbs } = useIntlayer("dashboard-debts-new");
    const choices: readonly NewVerb[] = onCredit ? ["bought", "sold"] : ["lent", "borrowed"];
    return (
        <div className="border-app-rule bg-app-bg mt-[18px] grid grid-cols-2 rounded-[10px] border p-[3px] @max-[32rem]:mt-3.5">
            <ToggleGroup
                aria-label={title.value}
                className="contents"
                onValueChange={(next) => {
                    const [picked] = next;
                    if (picked === "lent" || picked === "borrowed" || picked === "bought" || picked === "sold") {
                        onChange(picked);
                    }
                }}
                value={[verb]}
            >
                {choices.map((each) => (
                    <ToggleGroupItem
                        className="text-app-muted hover:text-app-ink data-pressed:bg-app-fill data-pressed:text-app-ink @min-[32rem]:text-app-compact h-[42px] w-full min-w-0 rounded-[7px] px-1 text-[17px] font-[550] tracking-[-0.03em] whitespace-nowrap hover:bg-transparent data-pressed:shadow-[inset_0_0_0_1px_var(--color-app-rule)]"
                        key={each}
                        value={each}
                    >
                        {verbs[each]}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}

function CategoryRow({
    income,
    onPick,
    onTouched,
    showError,
    value,
}: {
    income: boolean;
    onPick: (id: string) => void;
    onTouched: () => void;
    showError: boolean;
    value: string | null;
}) {
    const { fields } = useIntlayer("dashboard-debts-new");
    return (
        <div className="border-app-rule border-t py-2" data-category-trigger>
            <div className="text-app-body flex min-h-[34px] items-center justify-between gap-2.5">
                <span className="text-app-body text-app-ink">{income ? fields.income : fields.expense}</span>
                <CategorySelect
                    income={income}
                    invalid={showError}
                    onPick={onPick}
                    onTouched={onTouched}
                    value={value}
                />
            </div>
            {showError ? (
                <p className="text-app-danger-text text-app-label mt-1.5" role="alert">
                    {fields.categoryRequired}
                </p>
            ) : null}
        </div>
    );
}

function DateNoteRow({
    day,
    max,
    note,
    onDay,
    onNote,
}: {
    day: string;
    max: string;
    note: string;
    onDay: (day: string) => void;
    onNote: (note: string) => void;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const date = useDateFormat();
    return (
        <div className={PAIR}>
            <DayPopover
                align="start"
                ariaLabel={form.date.value}
                day={day}
                max={max}
                onPick={onDay}
                triggerClassName="text-app-body hover:bg-transparent data-popup-open:border-transparent border-0 bg-transparent px-0 text-app-ink shadow-none"
            >
                <HugeiconsIcon
                    aria-hidden
                    className="text-app-muted"
                    icon={Calendar03Icon}
                    size={18}
                    strokeWidth={1.65}
                />
                <span>{date.day(day)}</span>
                <HugeiconsIcon
                    aria-hidden
                    className="text-app-muted"
                    icon={ArrowDown01Icon}
                    size={14}
                    strokeWidth={1.65}
                />
            </DayPopover>
            <NoteRow note={note} onNote={onNote} />
        </div>
    );
}

function DueRow({
    onDay,
    owing,
    planBad,
    planDay,
}: {
    onDay: (day: string | null) => void;
    owing: boolean;
    planBad: boolean;
    planDay: string | null;
}) {
    const { form } = useIntlayer("dashboard-debts");
    const { fields } = useIntlayer("dashboard-debts-new");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const { today } = ledger;
    const days = payDays(today);
    const quickEntries = [
        { day: days.tomorrow, key: "tomorrow", label: fields.tomorrow },
        { day: days.friday, key: "friday", label: fields.friday },
        { day: days.endOfMonth, key: "endOfMonth", label: fields.endOfMonth },
    ] as const;
    const quickSelected = quickEntries.find((entry) => entry.day === planDay)?.key ?? null;
    const label = owing ? form.payBackBy : fields.getPaidBy;
    let selectedQuick: string[] = [];
    if (quickSelected !== null) {
        selectedQuick = [quickSelected];
    }
    let triggerLabel: string = fields.addDate.value;
    if (planDay !== null) {
        triggerLabel = `${label.value}: ${date.day(planDay)}`;
    }
    let calendarText: ReactNode = fields.addDate;
    if (planDay !== null) {
        calendarText = date.day(planDay);
    }
    return (
        <>
            <div className={cn(PAIR, "@max-[32rem]:block @max-[32rem]:py-[13px]")}>
                <span className="text-app-body text-app-ink block">{label}</span>
                <div className="flex items-center gap-1.5 @max-[32rem]:mt-[9px] @max-[32rem]:grid @max-[32rem]:grid-cols-[1fr_.75fr_1.24fr_1fr] @max-[32rem]:gap-1">
                    <ToggleGroup
                        aria-label={label.value}
                        className="flex items-center gap-1.5 @max-[32rem]:contents"
                        onValueChange={(next) => {
                            if (next.length === 0) {
                                onDay(null);
                                return;
                            }
                            const [picked] = next;
                            const found = quickEntries.find((entry) => entry.key === picked);
                            if (found) {
                                onDay(found.day);
                            }
                        }}
                        value={selectedQuick}
                    >
                        {quickEntries.map((entry) => (
                            <ToggleGroupItem
                                className={cn(QUICK_BUTTON, "@max-[32rem]:w-full")}
                                key={entry.key}
                                value={entry.key}
                            >
                                {entry.label}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                    <DayPopover
                        align="end"
                        ariaLabel={triggerLabel}
                        clearLabel={fields.clearDate.value}
                        day={planDay}
                        min={addDays(today, 1)}
                        onClear={() => onDay(null)}
                        onPick={onDay}
                        selected={planDay !== null && quickSelected === null}
                        triggerClassName={cn(
                            "text-app-label text-app-ink @max-[32rem]:text-app-caption h-[34px] px-2.5 font-medium @max-[32rem]:h-10 @max-[32rem]:w-full @max-[32rem]:px-1"
                        )}
                    >
                        <HugeiconsIcon aria-hidden icon={Calendar03Icon} size={16} strokeWidth={1.65} />
                        <span>{calendarText}</span>
                    </DayPopover>
                </div>
            </div>
            {planBad ? (
                <p className="text-app-danger-text text-app-label pb-2" role="alert">
                    {form.dateRequired}
                </p>
            ) : null}
        </>
    );
}

function ActivityLine({
    after,
    amount,
    before,
    currency,
    day,
    figure,
    verb,
}: {
    after: number;
    amount: number;
    before: number;
    currency: string;
    day: string;
    figure: (amount: number, currency: string) => string;
    verb: NewVerb;
}) {
    const { activity } = useIntlayer("dashboard-debts-new");
    const date = useDateFormat();
    return (
        <div className="border-app-rule text-app-body @max-[32rem]:text-app-caption flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t py-[14px] tabular-nums @min-[32rem]:justify-between @min-[32rem]:py-[18px]">
            <span className="flex items-baseline gap-1.5">
                {activity.before}
                <span className="font-mono font-medium">{figure(Math.abs(before), currency)}</span>
            </span>
            <span className="flex items-baseline gap-2">
                <span aria-hidden className="text-app-muted">
                    ·
                </span>
                <span>
                    {date.day(day)} {activity.did[verb]}{" "}
                    <span className="font-mono font-medium">{figure(amount, currency)}</span>
                </span>
            </span>
            <span className="flex items-baseline gap-2">
                <span aria-hidden className="text-app-muted">
                    ·
                </span>
                <span className="flex items-baseline gap-1.5">
                    {activity.now}
                    <span className="font-mono font-medium">{figure(Math.abs(after), currency)}</span>
                </span>
            </span>
        </div>
    );
}

function useDebtState({
    ledgerCurrency,
    preset,
    seed,
    startVerb,
}: {
    ledgerCurrency: string;
    preset: DebtRow | null;
    seed?: NewDebtValues;
    startVerb: NewVerb;
}) {
    const [verb, setVerb] = useState<NewVerb>(seed?.verb ?? startVerb);
    const [typed, setTyped] = useState<number | null>(seed?.amount ?? null);
    const [name, setName] = useState(seed?.name ?? preset?.account.name ?? "");
    const [currencyPick, setCurrencyPick] = useState(seed?.currency ?? ledgerCurrency);
    const [categoryId, setCategoryId] = useState<string | null>(seed?.categoryId ?? null);
    const [note, setNote] = useState(seed?.note ?? "");
    const [moveState, setMove, setDateInvalid, dateInvalid] = useMoveState(seed?.move);
    const [planDay, setPlanDay] = useState<string | null>(seed?.planDay ?? null);
    const [planChoice, setPlanChoice] = useState<PlanChoice | null>(seed?.planChoice ?? null);
    const [problem, setProblem] = useState<Problem>(seed?.problem ?? null);
    const [payoffBlocked, setPayoffBlocked] = useState(false);
    const [touched, setTouched] = useState({ amount: false, category: false, name: false });
    const [tried, setTried] = useState(false);
    const [crossReplaced, setCrossReplaced] = useState(0);
    const [heroPending, setHeroPending] = useState(false);
    const [inlinePending, setInlinePending] = useState(false);
    return {
        categoryId,
        crossReplaced,
        currencyPick,
        dateInvalid,
        heroPending,
        inlinePending,
        moveState,
        name,
        note,
        payoffBlocked,
        planChoice,
        planDay,
        problem,
        setCategoryId,
        setCrossReplaced,
        setCurrencyPick,
        setDateInvalid,
        setHeroPending,
        setInlinePending,
        setMove,
        setName,
        setNote,
        setPayoffBlocked,
        setPlanChoice,
        setPlanDay,
        setProblem,
        setTried,
        setTouched,
        setTyped,
        setVerb,
        touched,
        tried,
        typed,
        verb,
    };
}

type DebtState = ReturnType<typeof useDebtState>;

function debtChecks({
    amount,
    capsAccounts,
    isNewPerson,
    move,
    moveInfo,
    name,
    onCredit,
    planDay,
    planChoice,
    personOpen,
    personQuery,
    state,
    today,
}: {
    amount: number;
    capsAccounts: boolean;
    isNewPerson: boolean;
    move: Move;
    moveInfo: { newDay: string; oldDay: string } | null;
    name: string;
    onCredit: boolean;
    planDay: string | null;
    planChoice: PlanChoice | null;
    personOpen: boolean;
    personQuery: string;
    state: DebtState;
    today: string;
}) {
    const planProblems = moveProblems(move, false);
    const amountBad = !(amount > 0);
    const nameBad = name.trim() === "";
    const categoryBad = onCredit && state.categoryId === null;
    const planBad = planDay !== null && planDay <= today;
    const choiceBad = moveInfo !== null && planChoice === null;
    const capBad = isNewPerson && name.trim() !== "" && capsAccounts;
    const typing = personOpen && personQuery.trim() !== "";
    const pending = state.heroPending || state.inlinePending;
    let ready = true;
    const blockers = [
        amountBad,
        nameBad,
        categoryBad,
        planBad,
        planProblems.cross,
        planProblems.usd,
        choiceBad,
        capBad,
        typing,
        pending,
    ];
    for (const blocker of blockers) {
        if (blocker) {
            ready = false;
        }
    }
    let canPreview = false;
    if (amount > 0 && !nameBad && !planProblems.cross && !planProblems.usd && !planBad && !typing) {
        canPreview = true;
    }
    const showAmountError = (state.touched.amount || state.tried) && amountBad;
    const showCategoryError = categoryBad && (amount > 0 || state.touched.category || state.tried);
    const showNameError = (state.touched.name || state.tried) && nameBad;
    return {
        amountBad,
        canPreview,
        capBad,
        categoryBad,
        nameBad,
        planBad,
        planProblems,
        ready,
        showAmountError,
        showCategoryError,
        showNameError,
        typing,
    };
}

function useDebtView({
    accounts,
    capsAccounts,
    person,
    personOpen,
    personQuery,
    seedCurrency,
    state,
    stateLedger,
}: {
    accounts: AccountRow[];
    capsAccounts: boolean;
    person: DebtRow | null;
    personOpen: boolean;
    personQuery: string;
    seedCurrency?: string;
    state: DebtState;
    stateLedger: ReturnType<typeof useDashboard>["ledger"];
}) {
    const { today } = stateLedger;
    const currency = person?.account.currency ?? state.currencyPick;
    const extraCurrencies = seedCurrency === undefined ? [] : [seedCurrency];
    const currencyChoices = [
        ...new Set([
            stateLedger.currency,
            ...accounts.map((row) => row.currency),
            ...extraCurrencies,
            ...PICKABLE_CURRENCY_CODES,
        ]),
    ];
    const canPickCurrency = person === null;
    const onCredit = isOnCredit(state.verb);
    const amount = roundMoney(state.typed ?? 0, decimalsFor(currency));
    useOnChange([currency], () => {
        if (state.typed !== null && state.typed !== amount) {
            state.setTyped(amount);
        }
    });
    const fallback = defaultAccount(accounts, currency);
    const moved = moveOf(stateLedger, {
        amount,
        fallback: onCredit ? null : fallback,
        personCurrency: currency,
        rows: onCredit ? [] : accounts,
        state: state.moveState,
    });
    const move: Move = {
        ...moved,
        dateInvalid: state.dateInvalid,
        set: state.setMove,
        setDateInvalid: state.setDateInvalid,
    };
    const account = onCredit ? null : move.account;
    const before = person?.account.balance ?? 0;
    const after = roundMoney(before + signedByVerb(state.verb, amount), decimalsFor(currency));
    let owing = after < 0;
    if (after === 0) {
        owing = signedByVerb(state.verb, 1) < 0;
    }
    let moveInfo = null;
    if (amount > 0 && state.planDay !== null && after !== 0) {
        moveInfo = planMove(stateLedger, person, state.planDay, after);
    }
    const choiceKey = [
        person?.account.id ?? "new",
        state.verb,
        amount,
        currency,
        state.planDay ?? "",
        moveInfo?.oldDay ?? "",
    ].join("|");
    const checks = debtChecks({
        amount,
        capsAccounts,
        isNewPerson: person === null,
        move,
        moveInfo,
        name: state.name,
        onCredit,
        planDay: state.planDay,
        planChoice: state.planChoice,
        personOpen,
        personQuery,
        state,
        today,
    });
    return {
        account,
        after,
        amount,
        before,
        canPickCurrency,
        canPreview: checks.canPreview,
        capBad: checks.capBad,
        categoryBad: checks.categoryBad,
        choiceKey,
        currency,
        currencyChoices,
        move,
        moveInfo,
        nameBad: checks.nameBad,
        onCredit,
        owing,
        person,
        planBad: checks.planBad,
        planProblems: checks.planProblems,
        ready: checks.ready,
        showAmountError: checks.showAmountError,
        showCategoryError: checks.showCategoryError,
        showNameError: checks.showNameError,
        typing: checks.typing,
    };
}

function useDebtPersonSearch({
    choices,
    edited,
    name,
    people,
    preset,
    setCrossReplaced,
    setMove,
    setName,
    setTouched,
}: {
    choices: readonly { id: string; name: string }[];
    edited: () => void;
    name: string;
    people: readonly DebtRow[];
    preset: DebtRow | null;
    setCrossReplaced: (update: (count: number) => number) => void;
    setMove: (patch: { accountId?: string | null; cross?: number | null }) => void;
    setName: (name: string) => void;
    setTouched: (
        update: (last: { amount: boolean; category: boolean; name: boolean }) => {
            amount: boolean;
            category: boolean;
            name: boolean;
        }
    ) => void;
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [pickedId, setPickedId] = useState(preset?.account.id ?? null);
    const queryRef = useRef("");
    const updateQuery = (next: string) => {
        queryRef.current = next;
        setQuery(next);
    };
    const commitName = (next: string, id: string | null = null) => {
        setPickedId(id);
        setName(next);
        setTouched((last) => ({ ...last, name: true }));
        edited();
        setMove({ accountId: undefined, cross: undefined });
        setCrossReplaced((count) => count + 1);
    };
    const openPerson = () => {
        updateQuery("");
        setOpen(true);
    };
    const closePerson = () => {
        const typedName = queryRef.current.trim();
        updateQuery("");
        setOpen(false);
        if (typedName !== "") {
            commitName(typedName);
            return;
        }
        if (name.trim() === "") {
            setTouched((last) => ({ ...last, name: true }));
        }
    };
    const pickPerson = (next: PersonItem) => {
        updateQuery("");
        setOpen(false);
        commitName(next.name, next.row?.account.id ?? null);
    };
    const typing = open && query.trim() !== "";
    const shownName = typing ? query.trim() : name;
    const resolve = (text: string, id: string | null) => {
        const accountId = id ?? matchPerson(choices, text)?.id;
        return people.find((row) => row.account.id === accountId) ?? null;
    };
    const person = resolve(name, pickedId);
    const shownPerson = typing ? resolve(shownName, null) : person;
    return { closePerson, open, openPerson, person, pickPerson, query, shownName, shownPerson, updateQuery };
}

function useDebtActions({
    accounts,
    edited,
    payoff,
    person,
    setCategoryId,
    setCrossReplaced,
    setCurrencyPick,
    setMove,
    setPayoffBlocked,
    setPlanDay,
    setProblem,
    setVerb,
    verb,
}: {
    accounts: AccountRow[];
    edited: () => void;
    payoff: ReturnType<typeof usePayoffPlanGate>;
    person: DebtRow | null;
    setCategoryId: (id: string | null) => void;
    setCrossReplaced: (update: (count: number) => number) => void;
    setCurrencyPick: (currency: string) => void;
    setMove: (patch: { accountId?: string | null; cross?: number | null }) => void;
    setPayoffBlocked: (blocked: boolean) => void;
    setPlanDay: (day: string | null) => void;
    setProblem: (problem: Problem) => void;
    setVerb: (verb: NewVerb) => void;
    verb: NewVerb;
}) {
    const changeVerb = (next: NewVerb) => {
        if (next === verb) {
            return;
        }
        setVerb(next);
        setCategoryId(null);
        edited();
    };
    const changeMode = (next: string) => {
        if (next !== "money" && next !== "credit") {
            return;
        }
        if (next === modeOf(verb)) {
            return;
        }
        changeVerb(firstVerb(next));
    };
    const pickAccount = (accountId: string | null) => {
        setMove({ accountId, cross: undefined });
        setCrossReplaced((count) => count + 1);
        edited();
        if (person === null && accountId !== null) {
            const pickedRow = accounts.find((row) => row.id === accountId);
            if (pickedRow) {
                setCurrencyPick(pickedRow.currency);
            }
        }
    };
    const choosePlanDay = (day: string | null) => {
        if (day !== null && payoff.full(person?.account.id ?? null)) {
            setPayoffBlocked(true);
            setProblem(null);
            return;
        }
        setPayoffBlocked(false);
        setPlanDay(day);
        setProblem(null);
    };
    return { changeMode, changeVerb, choosePlanDay, pickAccount };
}

function useDebtSubmit({
    copy,
    db,
    ledger,
    onClose,
    payoff,
    reopen,
    setProblem,
    setTried,
    settledText,
    state,
    view,
    write,
}: {
    copy: ReturnType<typeof useIntlayer<"dashboard-debts-new">>;
    db: ReturnType<typeof useLedgerDb>;
    ledger: ReturnType<typeof useDashboard>["ledger"];
    onClose: () => void;
    payoff: ReturnType<typeof usePayoffPlanGate>;
    reopen: ReturnType<typeof useDebtFlows>["reopen"];
    setProblem: (problem: Problem) => void;
    setTried: (tried: boolean) => void;
    settledText: (name: string) => string;
    state: DebtState;
    view: ReturnType<typeof useDebtView>;
    write: ReturnType<typeof useWrite>;
}) {
    const submit = (at: number) => {
        setTried(true);
        if (view.ready === false) {
            setProblem(null);
            let selector = "[data-amount-input]";
            if (view.planProblems.cross || view.planProblems.usd) {
                selector = "[data-inline-input]";
            } else if (view.nameBad) {
                selector = "[data-slot=combobox-trigger]";
            } else if (view.categoryBad) {
                selector = "[data-category-trigger] button";
            }
            document.querySelector<HTMLElement>(selector)?.focus();
            return;
        }
        setProblem(null);
        const current = { ...ledger, books: ledgerBooks(db) };
        const id = view.person?.account.id ?? crypto.randomUUID();
        const trimmed = state.name.trim();
        const entry: NewDebtEntry = {
            amount: view.amount,
            categoryId: state.categoryId,
            currency: view.currency,
            move: view.move,
            name: trimmed,
            note: state.note,
            person: view.person,
            planCapFull: payoff.full(view.person?.account.id ?? null),
            planChoice: view.moveInfo === null ? null : state.planChoice,
            planDay: state.planDay,
            usd: view.move.usd,
            verb: state.verb,
        };
        const made = newDebtWriteRows(current, entry, id, crypto.randomUUID(), at);
        if ("problem" in made) {
            if (made.problem === "planCap") {
                state.setPayoffBlocked(true);
            } else if (made.problem !== "choiceRequired") {
                setProblem(made.problem);
            }
            return;
        }
        const settles = view.person !== null && view.before !== 0 && view.after === 0;
        const values: NewDebtValues = {
            amount: view.amount,
            categoryId: state.categoryId,
            currency: view.currency,
            move: {
                accountId: view.move.account?.id ?? state.moveState.accountId,
                cross: state.moveState.cross,
                day: state.moveState.day,
                usd: state.moveState.usd,
            },
            name: state.name,
            note: state.note,
            planChoice: state.planChoice,
            planDay: state.planDay,
            problem: null,
            verb: state.verb,
        };
        void write(made.rows, settles ? settledText(trimmed) : copy.toast.saved({ name: trimmed }).value, true).then(
            (saved) => {
                if (!saved) {
                    reopen({
                        draft: { ...values, problem: "saveFailed" },
                        kind: "new",
                        personId: view.person?.account.id ?? null,
                        verb: state.verb,
                    });
                }
            }
        );
        onClose();
    };
    return submit;
}

function TailBlock({
    account,
    after,
    amount,
    before,
    canPreview,
    currency,
    day,
    figure,
    problem,
    readback,
    verb,
}: {
    account: AccountRow | null;
    after: number;
    amount: number;
    before: number;
    canPreview: boolean;
    currency: string;
    day: string;
    figure: (amount: number, currency: string) => string;
    problem: Problem;
    readback: string;
    verb: NewVerb;
}) {
    const { refusal } = useIntlayer("dashboard-debts-new");
    const date = useDateFormat();
    let content: ReactNode = null;
    if (problem === null) {
        if (canPreview) {
            content = (
                <>
                    <ActivityLine
                        after={after}
                        amount={amount}
                        before={before}
                        currency={currency}
                        day={day}
                        figure={figure}
                        verb={verb}
                    />
                    <p className="border-app-rule mt-auto border-t py-[14px] text-[15px] leading-normal font-medium tracking-[-0.015em] @min-[32rem]:py-[15px]">
                        {readback}
                    </p>
                </>
            );
        }
    } else {
        let message: ReactNode = refusal.failed;
        if (problem === "rateMissing") {
            message = refusal.rate({
                currency: rateCurrencyOf(currency, account),
                date: date.day(day),
            });
        }
        content = (
            <p
                className="text-app-danger-text border-app-rule mt-auto border-t py-4 text-[15px] leading-normal font-medium"
                role="alert"
            >
                {message}
            </p>
        );
    }
    return content;
}

function EndpointBlock({
    account,
    accounts,
    amount,
    move,
    nameErrorBlock,
    onAccount,
    onClosePerson,
    onCredit,
    onOpenPerson,
    onPickPerson,
    onQuery,
    owing,
    people,
    person,
    personOpen,
    personQuery,
    problem,
    showNameError,
    shownName,
    shownPerson,
    verb,
}: {
    account: AccountRow | null;
    accounts: AccountRow[];
    amount: number;
    move: Move;
    nameErrorBlock: ReactNode;
    onAccount: (id: string | null) => void;
    onClosePerson: () => void;
    onCredit: boolean;
    onOpenPerson: () => void;
    onPickPerson: (item: PersonItem) => void;
    onQuery: (query: string) => void;
    owing: boolean;
    people: readonly DebtRow[];
    person: DebtRow | null;
    personOpen: boolean;
    personQuery: string;
    problem: Problem;
    showNameError: boolean;
    shownName: string;
    shownPerson: DebtRow | null;
    verb: NewVerb;
}) {
    const copy = useIntlayer("dashboard-debts-new");
    const left = onCredit ? (
        <>
            <strong className={ENDPOINT_FONT}>{copy.status.you}</strong>
            <small className={SMALL}>{owing ? copy.status.youOweSide : copy.status.youGetSide}</small>
        </>
    ) : (
        <>
            <AccountSelect onPick={onAccount} rows={accounts} value={account?.id ?? null} />
            <small className={SMALL}>
                <AccountSummary account={account} amount={amount} move={move} problem={problem} verb={verb} />
            </small>
        </>
    );
    return (
        <div className="relative mb-5">
            <RoutePath credit={onCredit} reversed={signedByVerb(verb, 1) < 0} />
            <div className="mt-1 flex items-start justify-between gap-2">
                <div className="min-w-0 text-start">{left}</div>
                <div className="min-w-0 text-end">
                    <PersonPicker
                        invalid={showNameError}
                        onClose={onClosePerson}
                        onOpen={onOpenPerson}
                        onPick={onPickPerson}
                        onQuery={onQuery}
                        open={personOpen}
                        people={people}
                        person={person}
                        query={personQuery}
                        shownName={shownName}
                    />
                    <small className={SMALL}>
                        <PersonSummary person={shownPerson} shownName={shownName} />
                    </small>
                </div>
            </div>
            {nameErrorBlock}
        </div>
    );
}

function DebtFooter({
    cancel,
    formId,
    onClose,
    saveDisabled,
    saveLabel,
}: {
    cancel: ReactNode;
    formId: string;
    onClose: () => void;
    saveDisabled: boolean;
    saveLabel: ReactNode;
}) {
    return (
        <>
            <Button onClick={onClose} type="button" variant="outline">
                {cancel}
            </Button>
            <Button disabled={saveDisabled} form={formId} type="submit" variant="default">
                {saveLabel}
            </Button>
        </>
    );
}

export function NewDebtFlow({
    draft: seed,
    onClose,
    onExited,
    open,
    personId,
    verb: startVerb,
}: {
    draft?: NewDebtValues;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    personId: string | null;
    verb: NewVerb;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const copy = useIntlayer("dashboard-debts-new");
    const { cancel, form } = useIntlayer("dashboard-debts");
    const write = useWrite();
    const settledText = useSettledToast();
    const { reopen } = useDebtFlows();
    const caps = useAccountCaps();
    const payoff = usePayoffPlanGate();
    const figure = useFigureMoney();
    const date = useDateFormat();
    const formId = useId();
    const accounts = useMoneyAccounts();
    const { model } = useDebts();
    const people = peopleOf(model);
    const choices = people.map((row) => ({ id: row.account.id, name: row.account.name }));
    const preset = personId === null ? null : (people.find((row) => row.account.id === personId) ?? null);
    const formRef = useRef<HTMLFormElement>(null);
    const state = useDebtState({ ledgerCurrency: ledger.currency, preset, seed, startVerb });
    const edited = () => {
        state.setProblem(null);
        state.setPayoffBlocked(false);
    };
    const search = useDebtPersonSearch({
        choices,
        edited,
        name: state.name,
        people,
        preset,
        setCrossReplaced: state.setCrossReplaced,
        setMove: state.setMove,
        setName: state.setName,
        setTouched: state.setTouched,
    });
    const view = useDebtView({
        accounts,
        capsAccounts: caps.accounts,
        person: search.person,
        personOpen: search.open,
        personQuery: search.query,
        seedCurrency: seed?.currency,
        state,
        stateLedger: ledger,
    });
    useOnChange([view.choiceKey], () => {
        state.setPlanChoice(null);
    });
    const actions = useDebtActions({
        accounts,
        edited,
        payoff,
        person: view.person,
        setCategoryId: state.setCategoryId,
        setCrossReplaced: state.setCrossReplaced,
        setCurrencyPick: state.setCurrencyPick,
        setMove: state.setMove,
        setPayoffBlocked: state.setPayoffBlocked,
        setPlanDay: state.setPlanDay,
        setProblem: state.setProblem,
        setVerb: state.setVerb,
        verb: state.verb,
    });
    const submit = useDebtSubmit({
        copy,
        db,
        ledger,
        onClose,
        payoff,
        reopen,
        setProblem: state.setProblem,
        setTried: state.setTried,
        settledText,
        state,
        view,
        write,
    });
    let readback = "";
    if (view.canPreview && state.problem === null) {
        readback = buildReadback({
            account: view.account,
            after: view.after,
            amount: view.amount,
            copy: copy.readback,
            currency: view.currency,
            date,
            figure,
            moveInfo: view.moveInfo,
            name: state.name.trim(),
            onCredit: view.onCredit,
            person: view.person,
            planChoice: state.planChoice,
            planDay: state.planDay,
            verb: state.verb,
        });
    }
    const saveDisabled = state.problem === null && !view.ready;
    let saveLabel: ReactNode = form.save;
    if (state.problem !== null) {
        saveLabel = copy.refusal.retry;
    }
    let capBlock: ReactNode = null;
    if (view.capBad) {
        capBlock = (
            <div className="pb-2">
                <CapStatus
                    count={caps.used.accounts}
                    onGetPro={() => {
                        onClose();
                        openPaywall("people");
                    }}
                    trigger="people"
                />
            </div>
        );
    }
    let payoffCapBlock: ReactNode = null;
    if (state.payoffBlocked) {
        payoffCapBlock = (
            <div className="pb-2">
                <CapStatus
                    count={payoff.used(view.person?.account.id ?? null)}
                    onGetPro={() => {
                        onClose();
                        openPaywall("payoff_plans");
                    }}
                    trigger="payoff_plans"
                />
            </div>
        );
    }
    const decisionBlock =
        view.moveInfo === null ? null : (
            <PlanDecision
                after={view.after}
                before={view.before}
                currency={view.currency}
                money={figure}
                onChoice={(next) => {
                    state.setPlanChoice(next);
                    state.setProblem(null);
                }}
                oldDay={view.moveInfo.oldDay}
                newDay={view.moveInfo.newDay}
                personName={view.person?.account.name ?? state.name.trim()}
                value={state.planChoice}
            />
        );
    let nameErrorBlock: ReactNode = null;
    if (view.showNameError) {
        nameErrorBlock = (
            <p className="text-app-danger-text text-app-label mt-1 text-end" role="alert">
                {form.nameRequired}
            </p>
        );
    }
    let categoryBlock: ReactNode = null;
    if (view.onCredit) {
        categoryBlock = (
            <CategoryRow
                income={state.verb === "sold"}
                onPick={(next) => {
                    state.setCategoryId(next);
                    state.setTouched((last) => ({ ...last, category: true }));
                    edited();
                }}
                onTouched={() => state.setTouched((last) => ({ ...last, category: true }))}
                showError={view.showCategoryError}
                value={state.categoryId}
            />
        );
    }
    return (
        <NewDebtShell
            footer={
                <DebtFooter
                    cancel={cancel}
                    formId={formId}
                    onClose={onClose}
                    saveDisabled={saveDisabled}
                    saveLabel={saveLabel}
                />
            }
            initialFocus={() => formRef.current?.querySelector<HTMLElement>("[data-amount-input]") ?? null}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={copy.title}
        >
            <ModesTabs onChange={actions.changeMode} value={modeOf(state.verb)} />
            <form
                className="flex min-h-0 flex-1 flex-col px-[17px] pb-5 @min-[32rem]:px-7 @min-[32rem]:pb-0"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    submit(Date.now());
                }}
                ref={formRef}
            >
                <VerbControl onCredit={view.onCredit} onChange={actions.changeVerb} verb={state.verb} />
                <HeroAmount
                    amount={state.typed === null ? null : view.amount}
                    canPickCurrency={view.canPickCurrency}
                    currencies={view.currencyChoices}
                    currency={view.currency}
                    error={view.showAmountError ? form.amountRequired : null}
                    onAmount={(next) => {
                        state.setTyped(next);
                        edited();
                    }}
                    onCurrency={(next) => {
                        state.setCurrencyPick(next);
                        state.setMove({ cross: undefined });
                        state.setCrossReplaced((count) => count + 1);
                        edited();
                    }}
                    onDraft={state.setHeroPending}
                    onTouch={() => state.setTouched((last) => ({ ...last, amount: true }))}
                />
                <EndpointBlock
                    account={view.account}
                    accounts={accounts}
                    amount={view.amount}
                    move={view.move}
                    nameErrorBlock={nameErrorBlock}
                    onAccount={actions.pickAccount}
                    onClosePerson={search.closePerson}
                    onCredit={view.onCredit}
                    onOpenPerson={search.openPerson}
                    onPickPerson={search.pickPerson}
                    onQuery={search.updateQuery}
                    owing={view.owing}
                    people={people}
                    person={view.person}
                    personOpen={search.open}
                    personQuery={search.query}
                    problem={state.problem}
                    showNameError={view.showNameError}
                    shownName={search.shownName}
                    shownPerson={search.shownPerson}
                    verb={state.verb}
                />
                {capBlock}
                {categoryBlock}
                <RateFields
                    account={view.account}
                    crossReplaced={state.crossReplaced}
                    edited={edited}
                    move={view.move}
                    onDraft={state.setInlinePending}
                />
                <DateNoteRow
                    day={state.moveState.day}
                    max={ledger.today}
                    note={state.note}
                    onDay={(day) => {
                        state.setMove({ day });
                        edited();
                    }}
                    onNote={(next) => {
                        state.setNote(next);
                        edited();
                    }}
                />
                <DueRow
                    onDay={actions.choosePlanDay}
                    owing={view.owing}
                    planBad={view.planBad}
                    planDay={state.planDay}
                />
                {payoffCapBlock}
                {decisionBlock}
                <TailBlock
                    account={view.account}
                    after={view.after}
                    amount={view.amount}
                    before={view.before}
                    canPreview={view.canPreview}
                    currency={view.currency}
                    day={state.moveState.day}
                    figure={figure}
                    problem={state.problem}
                    readback={readback}
                    verb={state.verb}
                />
            </form>
        </NewDebtShell>
    );
}
