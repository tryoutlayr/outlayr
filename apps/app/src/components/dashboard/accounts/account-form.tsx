import Archive02Icon from "@hugeicons/core-free-icons/Archive02Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import { toAccountKind } from "@outlayr/money/account-kind";
import { movedDue, statementCycle } from "@outlayr/money/card-statement";
import type { StatementCycle } from "@outlayr/money/card-statement";
import { PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { decimalsFor } from "@outlayr/money/currency";
import { blocksSavedCurrency, fillsFullCap, freeLimitUsage, fullAccountCaps } from "@outlayr/money/free-limits";
import type { FreeLimitUsage } from "@outlayr/money/free-limits";
import { isInstallmentAppAccount, resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { merchantKey } from "@outlayr/money/merchant-key";
import { roundMoney } from "@outlayr/money/round";
import { useForm, useStore } from "@tanstack/react-form";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { CapStatus } from "@/components/dashboard/paywall/cap-copy";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { DialogFrame } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProLocked } from "@/lib/account-state";
import { createdAccount, editedAccount } from "@/lib/account-writes";
import { addDays } from "@/lib/ledger";
import type { LedgerBooks } from "@/lib/ledger-books";
import { openPaywall } from "@/lib/paywall-trigger";
import { logoUrl, photoSrc } from "@/lib/photo-src";
import { cn } from "@/lib/utils";

import { focusNode } from "./fields";
import { useAccountFlows } from "./flows";
import type { AccountFlow, AccountType } from "./flows";
import { Glyph } from "./glyph";
import { IdentityPicker, logoIdentity } from "./identity-picker";
import type { Identity } from "./identity-picker";
import { heldBalance } from "./model";
import { MoneyGroup } from "./money-group";

type Account = LedgerBooks["accounts"][number];

const DEFAULT_ICON: Record<AccountType, string> = { bank: "Bank", card: "CreditCard", cash: "Wallet01" };
const DAYS = Array.from({ length: 31 }, (_, index) => String(index + 1));
const DEFAULT_STATEMENT = 28;
const DEFAULT_PAYMENT = 20;

const blankIdentity = (type: AccountType): Identity => ({
    color: null,
    emoji: null,
    icon: DEFAULT_ICON[type],
    imageKey: null,
    preview: null,
});

const identityOf = (account: Account): Identity => {
    const domain = account.imageKey?.startsWith("merchants/") ? account.imageKey.slice("merchants/".length) : null;
    return {
        color: account.customColor,
        emoji: account.emoji,
        icon: account.icon,
        imageKey: account.imageKey,
        preview: domain === null ? null : logoUrl(domain),
    };
};

const logoFor = (name: string) => {
    const domain = resolveInstitutionDomain(merchantKey(name));
    return domain === null ? null : logoIdentity(domain);
};

type FormCap = "accounts" | "installment_apps" | null;

const formCapOf = (
    caps: ReturnType<typeof fullAccountCaps>,
    draft: { kind: string; name: string },
    before: { kind: string; name: string } | null
): FormCap => {
    if (!fillsFullCap(caps, draft, before)) {
        return null;
    }
    return isInstallmentAppAccount(draft) ? "installment_apps" : "accounts";
};

/** Its own component so the cap check stays out of the form's render, which the compiler already leaves alone. */
function AccountCapStatus({
    before,
    caps,
    counts,
    currencyBlocked,
    draft,
    onGetPro,
}: {
    before: { kind: string; name: string } | null;
    caps: ReturnType<typeof fullAccountCaps>;
    counts: FreeLimitUsage;
    currencyBlocked: boolean;
    draft: { kind: string; name: string };
    onGetPro: () => void;
}) {
    const cap = formCapOf(caps, draft, before);
    if (cap === "installment_apps") {
        return <CapStatus count={counts.installmentApps} trigger="installment_apps" />;
    }
    if (cap === "accounts") {
        return <CapStatus count={counts.accounts} trigger="accounts" />;
    }
    if (!currencyBlocked) {
        return null;
    }
    return <CapStatus count={counts.currencies} onGetPro={onGetPro} trigger="currencies" />;
}

function AccountSaveAction({
    before,
    caps,
    dim,
    draft,
    formId,
    onClose,
    recasting,
    saveLabel,
}: {
    before: { kind: string; name: string } | null;
    caps: ReturnType<typeof fullAccountCaps>;
    dim: boolean;
    draft: { kind: string; name: string };
    formId: string;
    onClose: () => void;
    recasting: boolean;
    saveLabel: ReactNode;
}) {
    const { getPro } = useIntlayer("paywall");
    const cap = formCapOf(caps, draft, before);
    if (cap === null) {
        return (
            <Button
                className={dim ? "opacity-50" : undefined}
                disabled={recasting}
                form={formId}
                type="submit"
                variant="default"
            >
                {saveLabel}
            </Button>
        );
    }
    return (
        <Button
            onClick={() => {
                onClose();
                openPaywall(cap);
            }}
            type="button"
            variant="default"
        >
            {getPro}
        </Button>
    );
}

function DayField({ label, onChange, value }: { label: ReactNode; onChange: (day: number) => void; value: number }) {
    const { flows } = useIntlayer("dashboard-accounts");
    const id = useId();
    return (
        <Field className="gap-1.5">
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Select
                items={DAYS.map((day) => ({ label: flows.day({ day }).value, value: day }))}
                onValueChange={(next) => {
                    if (next !== null) {
                        onChange(Number(next));
                    }
                }}
                value={String(value)}
            >
                <SelectTrigger id={id}>
                    <SelectValue className="font-mono tabular-nums" />
                </SelectTrigger>
                <SelectContent>
                    {DAYS.map((day) => (
                        <SelectItem key={day} value={day}>
                            {flows.day({ day })}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    );
}

/** The real due day of the statement in `cycle`. Clearing it goes back to the payment day. */
function StatementDueField({ cycle, onChange }: { cycle: StatementCycle; onChange: (day: string | null) => void }) {
    const { flows } = useIntlayer("dashboard-accounts");
    const id = useId();
    const shared = {
        labelledBy: id,
        max: cycle.latestDueOn,
        min: addDays(cycle.closedOn, 1),
        rail: false,
        value: cycle.dueOn,
    };
    return (
        <Field className="gap-1.5">
            <FieldLabel id={id}>{flows.thisStatementDue}</FieldLabel>
            {cycle.dueOn === cycle.scheduledDueOn ? (
                <DateField {...shared} onValue={onChange} />
            ) : (
                <DateField {...shared} onValue={onChange} optional />
            )}
        </Field>
    );
}

function startValues(account: Account | null, type: AccountType, balance: number, mainCurrency: string) {
    const currency = account?.currency ?? mainCurrency;
    const liability = account ? toAccountKind(account.kind) === "liability" : type === "card";
    return {
        balance: account ? balance : null,
        currency,
        identity: account ? identityOf(account) : blankIdentity(type),
        identityByHand: account ? Boolean(account.imageKey || account.emoji || account.icon) : false,
        limit: account?.creditLimit ?? null,
        liability,
        name: account?.name ?? "",
        negative: balance < 0 || (balance === 0 && liability),
        paymentDay: account?.paymentDay ?? DEFAULT_PAYMENT,
        statementDay: account?.statementDay ?? DEFAULT_STATEMENT,
        statementDue: account?.statementDue ?? null,
        type,
    };
}

export type AccountValues = ReturnType<typeof startValues>;

function accountDraft(
    value: {
        currency: string;
        identity: Identity;
        liability: boolean;
        name: string;
        paymentDay: number;
        statementDay: number;
        statementDue: string | null;
    },
    limit: number,
    today: string
) {
    const cycle = statementCycle(value.statementDay, value.paymentDay, today, value.statementDue);
    return {
        creditLimit: value.liability && limit > 0 ? limit : null,
        currency: value.currency,
        customColor: value.identity.color,
        emoji: value.identity.emoji,
        icon: value.identity.icon,
        imageColor: null,
        imageKey: value.identity.imageKey,
        kind: value.liability ? ("liability" as const) : ("asset" as const),
        name: value.name.trim(),
        paymentDay: value.liability ? value.paymentDay : null,
        statementDay: value.liability ? value.statementDay : null,
        statementDue: value.liability && cycle.dueOn !== cycle.scheduledDueOn ? value.statementDue : null,
    };
}

function TypeTabs({ onPick, value }: { onPick: (type: AccountType) => void; value: AccountType }) {
    const { flows } = useIntlayer("dashboard-accounts");
    const types = [
        { label: flows.bank, value: "bank" },
        { label: flows.cash, value: "cash" },
        { label: flows.cardOrLoan, value: "card" },
    ] as const;
    return (
        <Tabs
            className="gap-0"
            onValueChange={(next) => {
                const picked = types.find((each) => each.value === next);
                if (picked) {
                    onPick(picked.value);
                }
            }}
            value={value}
        >
            <TabsList
                aria-label={flows.accountType.value}
                className="bg-app-fill w-full p-1 max-[24rem]:h-auto!"
                size="input"
            >
                {types.map((type) => (
                    <TabsTrigger
                        className="flex-1 px-2 max-[24rem]:min-h-7 max-[24rem]:min-w-0 max-[24rem]:px-1 max-[24rem]:whitespace-normal"
                        key={type.value}
                        value={type.value}
                    >
                        {type.label}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function EditActions({ accountId, onSwitch }: { accountId: string; onSwitch: (flow: AccountFlow) => void }) {
    const { actions, flows } = useIntlayer("dashboard-accounts");
    return (
        <div className="border-app-rule flex gap-2 border-t pt-3">
            <Button
                className="flex-1"
                onClick={() => onSwitch({ accountId, kind: "archive" })}
                size="sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={Archive02Icon} className="text-muted-foreground" size={16} />
                {flows.archive}
            </Button>
            <Button
                className="text-destructive flex-1"
                onClick={() => onSwitch({ accountId, kind: "delete" })}
                size="sm"
                type="button"
                variant="ghost"
            >
                <Glyph icon={Delete02Icon} size={16} />
                {actions.delete}
            </Button>
        </div>
    );
}

/** Create and edit. Picking an identity by hand stops the name from suggesting a matched logo. */
export function AccountForm({
    account,
    draft: kept,
    onClose,
    onExited,
    onSwitch,
    open,
    type: startType,
}: {
    account: Account | null;
    draft?: AccountValues;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: AccountFlow) => void;
    open: boolean;
    type: AccountType;
}) {
    const { ledger, overview } = useDashboard();
    const committer = useLedgerCommitter();
    const { reopen } = useAccountFlows();
    const { flows } = useIntlayer("dashboard-accounts");
    const { locale } = useLocale();
    const id = useId();
    const nameId = `${id}-name`;
    const [nameGroup, setNameGroup] = useState<HTMLDivElement | null>(null);
    const startBalance = account ? heldBalance(ledger, account.localId) : 0;
    const start = startValues(account, startType, startBalance, ledger.currency);
    const locked = useProLocked();
    const live = ledger.books.accounts
        .filter((row) => row.deletedAt === null)
        .map((row) => ({ currency: row.currency, kind: row.kind ?? "asset", name: row.name, localId: row.localId }));
    const before = account ? { currency: account.currency, kind: account.kind ?? "asset", name: account.name } : null;
    const others = live.filter((row) => row.localId !== account?.localId);
    const usage = freeLimitUsage(live);
    const caps = fullAccountCaps(live, locked);
    const currencyBlocked = (next: { currency: string; kind: string; name: string }) =>
        blocksSavedCurrency(next, before, others, locked);
    const saveLimitOf = (draft: { currency: string; kind: string; name: string }) =>
        formCapOf(caps, draft, before) ?? (currencyBlocked(draft) ? ("currencies" as const) : null);
    const balanceDraft = useAmountDraft();
    const limitDraft = useAmountDraft();
    const [amountTried, setAmountTried] = useState(false);
    const [currencyNotice, setCurrencyNotice] = useState(false);

    const form = useForm({
        defaultValues: kept ?? start,
        onSubmit: ({ value }) => {
            if (balanceDraft.held.current || limitDraft.held.current) {
                setAmountTried(true);
                return;
            }
            const magnitude = Math.abs(value.balance ?? 0);
            let balance: number;
            if (account) {
                balance = value.balance ?? 0;
            } else {
                balance = value.negative && magnitude !== 0 ? -magnitude : magnitude;
            }
            const draft = accountDraft(value, value.limit ?? 0, ledger.today);
            const { books, opening } = committer.current();
            if (account && opening !== null && value.currency !== account.currency) {
                return;
            }
            const limit = saveLimitOf(draft);
            if (limit !== null) {
                if (limit === "currencies") {
                    setCurrencyNotice(true);
                    return;
                }
                onClose();
                openPaywall(limit);
                return;
            }
            const at = Date.now();
            const moneyTouched =
                value.balance !== start.balance ||
                value.negative !== start.negative ||
                value.currency !== start.currency;
            const row = account
                ? editedAccount(books, account, draft, moneyTouched ? balance : null, at, opening)
                : createdAccount(books, draft, balance, crypto.randomUUID(), at);
            void committer.commit([row], { failed: flows.saveFailed.value }).then((saved) => {
                if (!saved) {
                    reopen(
                        account
                            ? { accountId: account.localId, draft: value, kind: "edit" }
                            : { draft: value, kind: "create", type: value.type }
                    );
                }
            });
            onClose();
        },
        validators: {
            onSubmit: ({ value }) =>
                value.name.trim() === "" ? { fields: { name: flows.nameRequired.value } } : undefined,
        },
    });

    const type = useStore(form.store, (state) => state.values.type);
    const liability = useStore(form.store, (state) => state.values.liability);
    const currency = useStore(form.store, (state) => state.values.currency);
    const identity = useStore(form.store, (state) => state.values.identity);
    const identityByHand = useStore(form.store, (state) => state.values.identityByHand);
    const name = useStore(form.store, (state) => state.values.name);
    const attempted = useStore(form.store, (state) => state.submissionAttempts > 0);
    const seenPhoto = photoSrc(account?.imageKey);
    const editing = account !== null;
    const codes = [
        ...new Set([
            ledger.currency,
            ...overview.balances.accounts.map((row) => row.currency),
            ...PICKABLE_CURRENCY_CODES,
        ]),
    ];

    const pickType = (next: AccountType) => {
        form.setFieldValue("type", next);
        form.setFieldValue("liability", next === "card");
        form.setFieldValue("negative", next === "card");
        if (!form.state.values.identityByHand && form.state.values.identity.imageKey === null) {
            form.setFieldValue("identity", blankIdentity(next));
        }
    };
    // Either field can change the currency, so both amounts are rounded here, not only the one whose select was used.
    const pickCurrency = (code: string) => {
        if (currencyBlocked({ currency: code, kind: liability ? "liability" : "asset", name })) {
            setCurrencyNotice(true);
            return;
        }
        setCurrencyNotice(false);
        const rounded = (amount: number | null) => (amount === null ? null : roundMoney(amount, decimalsFor(code)));
        form.setFieldValue("currency", code);
        form.setFieldValue("balance", rounded(form.state.values.balance));
        form.setFieldValue("limit", rounded(form.state.values.limit));
    };
    const onName = (next: string) => {
        form.setFieldValue("name", next);
    };
    const card = !editing && type === "card";
    const createTitle = card ? flows.newCardTitle : flows.newTitle;
    const dim = name.trim() === "" && !attempted;
    const recasting = account !== null && ledger.opening !== null && currency !== account.currency;
    const draftNow = { currency, kind: liability ? "liability" : "asset", name };
    const suggestion = editing || identityByHand ? null : logoFor(name.trim());
    const shownIdentity = seenPhoto && !identity.preview ? { ...identity, preview: seenPhoto } : identity;
    const initials = name.trim().charAt(0).toLocaleUpperCase(locale);
    return (
        <DialogFrame
            footer={
                <>
                    <Button onClick={onClose} type="button" variant="secondary">
                        {flows.cancel}
                    </Button>
                    <AccountSaveAction
                        before={before}
                        caps={caps}
                        dim={dim}
                        draft={draftNow}
                        formId={id}
                        onClose={onClose}
                        recasting={recasting}
                        saveLabel={card ? flows.saveCard : flows.saveAccount}
                    />
                </>
            }
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            onOpenChangeComplete={(next) => {
                if (!next) {
                    onExited?.();
                }
            }}
            open={open}
            title={editing ? flows.editTitle : createTitle}
        >
            <form
                className="flex flex-col gap-4"
                id={id}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    void form.handleSubmit();
                }}
            >
                {editing ? null : <TypeTabs onPick={pickType} value={type} />}
                <form.Field name="name">
                    {(field) => {
                        const [error] = field.state.meta.errors;
                        return (
                            <Field className="gap-1.5" data-invalid={error ? true : undefined}>
                                <FieldLabel htmlFor={nameId}>{flows.name}</FieldLabel>
                                <InputGroup
                                    className={cn(error && "has-[[data-slot][aria-invalid=true]]:ring-3")}
                                    ref={setNameGroup}
                                >
                                    <InputGroupAddon
                                        align="inline-start"
                                        className="border-app-rule cursor-default gap-0 border-r pr-1 pl-1.5"
                                    >
                                        <IdentityPicker
                                            anchor={nameGroup}
                                            handPicked={identityByHand}
                                            identity={shownIdentity}
                                            initials={initials}
                                            label={flows.identityTitle.value}
                                            onChange={(next) => {
                                                form.setFieldValue("identity", next);
                                                form.setFieldValue("identityByHand", true);
                                            }}
                                            photoError={flows.photoFailed.value}
                                        />
                                    </InputGroupAddon>
                                    <InputGroupInput
                                        aria-invalid={error ? true : undefined}
                                        id={nameId}
                                        onBlur={field.handleBlur}
                                        onChange={(event) => onName(event.target.value)}
                                        placeholder={flows.namePlaceholder.value}
                                        ref={editing ? undefined : focusNode}
                                        value={field.state.value}
                                    />
                                    {suggestion?.preview ? (
                                        <InputGroupAddon align="inline-end" className="cursor-default pr-1.5">
                                            <InputGroupButton
                                                className="text-muted-foreground hover:text-app-ink gap-1.5 px-1.5"
                                                onClick={() => {
                                                    form.setFieldValue("identity", suggestion);
                                                    form.setFieldValue("identityByHand", true);
                                                }}
                                                size="sm"
                                                type="button"
                                                variant="ghost"
                                            >
                                                <img
                                                    alt=""
                                                    className="rounded-app-xs size-4 flex-none bg-white object-cover"
                                                    src={suggestion.preview}
                                                />
                                                {flows.useLogo}
                                            </InputGroupButton>
                                        </InputGroupAddon>
                                    ) : null}
                                </InputGroup>
                                {error ? <FieldError>{String(error)}</FieldError> : null}
                            </Field>
                        );
                    }}
                </form.Field>
                <form.Field name="balance">
                    {(amount) => (
                        <MoneyGroup
                            amount={amount.state.value}
                            codes={codes}
                            currency={currency}
                            error={amountTried && balanceDraft.pending ? flows.amountRequired.value : undefined}
                            invalid={amountTried && balanceDraft.pending}
                            label={flows.balance}
                            onAmount={amount.handleChange}
                            onCurrency={pickCurrency}
                            onDraft={balanceDraft.report}
                            signed={editing}
                        />
                    )}
                </form.Field>
                {editing ? (
                    <form.Field name="liability">
                        {(field) => (
                            <Field className="items-center" orientation="horizontal">
                                <FieldLabel id={`${id}-liability`}>{flows.cardOrLoan}</FieldLabel>
                                <Switch
                                    aria-labelledby={`${id}-liability`}
                                    checked={field.state.value}
                                    onCheckedChange={field.handleChange}
                                />
                            </Field>
                        )}
                    </form.Field>
                ) : (
                    <form.Field name="negative">
                        {(field) => (
                            <Field className="items-center" orientation="horizontal">
                                <FieldLabel id={`${id}-negative`}>{flows.negativeBalance}</FieldLabel>
                                <Switch
                                    aria-labelledby={`${id}-negative`}
                                    checked={field.state.value}
                                    onCheckedChange={field.handleChange}
                                />
                            </Field>
                        )}
                    </form.Field>
                )}
                {liability ? (
                    <>
                        <form.Field name="limit">
                            {(field) => (
                                <MoneyGroup
                                    amount={field.state.value}
                                    codes={[currency]}
                                    currency={currency}
                                    error={amountTried && limitDraft.pending ? flows.amountRequired.value : undefined}
                                    invalid={amountTried && limitDraft.pending}
                                    label={flows.creditLimit}
                                    onAmount={field.handleChange}
                                    onDraft={limitDraft.report}
                                />
                            )}
                        </form.Field>
                        <div className="grid grid-cols-2 gap-3">
                            <form.Field name="statementDay">
                                {(field) => (
                                    <DayField
                                        label={flows.statementCloses}
                                        onChange={field.handleChange}
                                        value={field.state.value}
                                    />
                                )}
                            </form.Field>
                            <form.Field name="paymentDay">
                                {(field) => (
                                    <DayField
                                        label={flows.paymentDue}
                                        onChange={field.handleChange}
                                        value={field.state.value}
                                    />
                                )}
                            </form.Field>
                        </div>
                        {account && account.loanTermMonths == null ? (
                            <form.Subscribe
                                selector={({ values }) =>
                                    statementCycle(
                                        values.statementDay,
                                        values.paymentDay,
                                        ledger.today,
                                        values.statementDue
                                    )
                                }
                            >
                                {(cycle) => (
                                    <StatementDueField
                                        cycle={cycle}
                                        onChange={(day) =>
                                            form.setFieldValue(
                                                "statementDue",
                                                day === null ? null : movedDue(cycle.closedOn, day)
                                            )
                                        }
                                    />
                                )}
                            </form.Subscribe>
                        ) : null}
                    </>
                ) : null}
                {account ? <EditActions accountId={account.localId} onSwitch={onSwitch} /> : null}
            </form>
            <AccountCapStatus
                before={before}
                caps={caps}
                counts={usage}
                currencyBlocked={currencyNotice}
                draft={draftNow}
                onGetPro={() => {
                    onClose();
                    openPaywall("currencies");
                }}
            />
        </DialogFrame>
    );
}
