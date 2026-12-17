import ImageAdd01Icon from "@hugeicons/core-free-icons/ImageAdd01Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { freeLimitUsage, fullAccountCaps } from "@outlayr/money/free-limits";
import { EVERY_ORDER, MAX_INSTALLMENT_COUNT, newInstallmentDraft } from "@outlayr/money/installment-draft";
import type { EveryOption } from "@outlayr/money/installment-draft";
import { installmentAppsIn, installmentRegion } from "@outlayr/money/institution-map";
import type { InstallmentApp } from "@outlayr/money/institution-map";
import { accountLook } from "@outlayr/money/ledger-log";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { CapStatus } from "@/components/dashboard/paywall/cap-copy";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile } from "@/components/ledger/tiles";
import { anyPendingDraft, useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { DialogFrame } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { useProLocked } from "@/lib/account-state";
import { createdAccount } from "@/lib/account-writes";
import { openAccounts, startOfDay } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { PurchaseSeed } from "@/lib/installment-scan";
import { feeRows, outsidePayment } from "@/lib/installment-writes";
import type { CommitRow } from "@/lib/ledger-committer";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";
import { planPurchase, purchaseInInstallments } from "@/lib/plan-writes";
import type { PurchaseDraft } from "@/lib/plan-writes";

import { focusNode } from "./fields";
import { useAccountFlows } from "./flows";
import type { AccountFlow } from "./flows";
import { Glyph } from "./glyph";
import { logoIdentity } from "./identity-picker";
import { MoneyGroup } from "./money-group";

const PRESET_COUNTS = [3, 4, 6, 12, 18] as const;
const OTHER_APP = "other";
const OTHER_COUNT = "other";

const pad = (value: number) => String(value).padStart(2, "0");
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const fromKey = (key: string) => {
    const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
    return new Date(year, month - 1, day);
};

function browserRegion() {
    try {
        return installmentRegion(new Intl.Locale(navigator.language).region);
    } catch {
        return null;
    }
}

function InstallmentsField({
    draft,
    label,
    onBlur,
    onChangeDraft,
    onOther,
    onPreset,
    other,
    otherLabel,
    otherValue,
    value,
}: {
    draft: string | null;
    label: string;
    onBlur: () => void;
    onChangeDraft: (text: string) => void;
    onOther: () => void;
    onPreset: (value: number) => void;
    other: boolean;
    otherLabel: ReactNode;
    otherValue: string;
    value: number;
}) {
    const labelId = useId();
    return (
        <Field className="gap-1.5">
            <FieldLabel id={labelId}>{label}</FieldLabel>
            <Select
                items={[
                    ...PRESET_COUNTS.map((count) => ({ label: String(count), value: String(count) })),
                    { label: String(otherLabel), value: otherValue },
                ]}
                onValueChange={(next) => {
                    if (next === null) {
                        return;
                    }
                    if (next === otherValue) {
                        onOther();
                        return;
                    }
                    const nextCount = Number(next);
                    if (PRESET_COUNTS.some((count) => count === nextCount)) {
                        onPreset(nextCount);
                    }
                }}
                value={other ? otherValue : String(value)}
            >
                <SelectTrigger aria-labelledby={labelId}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {PRESET_COUNTS.map((count) => (
                        <SelectItem key={count} value={String(count)}>
                            {count}
                        </SelectItem>
                    ))}
                    <SelectItem value={otherValue}>{otherLabel}</SelectItem>
                </SelectContent>
            </Select>
            {other ? (
                <Input
                    aria-labelledby={labelId}
                    max={MAX_INSTALLMENT_COUNT}
                    min={1}
                    onBlur={onBlur}
                    onChange={(event) => onChangeDraft(event.target.value)}
                    type="number"
                    value={draft ?? String(value)}
                />
            ) : null}
        </Field>
    );
}

/** Nothing to pick yet, so picking one of the region's apps creates it. */
function NoCardsSelect({
    labelledBy,
    onAdd,
    onOther,
}: {
    labelledBy: string;
    onAdd: (app: InstallmentApp) => void;
    onOther: () => void;
}) {
    const { purchase } = useIntlayer("dashboard-accounts");
    const { locale } = useLocale();
    const region = browserRegion();
    const apps = installmentAppsIn(region);
    const regionName = region && new Intl.DisplayNames([locale], { style: "short", type: "region" }).of(region);
    return (
        <Select
            onValueChange={(next) => {
                const app = apps.find((each) => each.id === next);
                if (app) {
                    onAdd(app);
                } else if (next === OTHER_APP) {
                    onOther();
                }
            }}
            value={null}
        >
            <SelectTrigger aria-labelledby={labelledBy}>
                <SelectValue placeholder={purchase.pick.value} />
            </SelectTrigger>
            <SelectContent>
                {apps.length > 0 ? (
                    <SelectGroup>
                        <SelectLabel>{purchase.appsIn({ region: regionName ?? "" })}</SelectLabel>
                        {apps.map((app) => (
                            <SelectItem key={app.id} value={app.id}>
                                <span className="flex w-full items-center justify-between gap-3">
                                    {app.label}
                                    <span className="text-app-tint">{purchase.add}</span>
                                </span>
                            </SelectItem>
                        ))}
                    </SelectGroup>
                ) : null}
                {apps.length > 0 ? <SelectSeparator /> : null}
                <SelectItem value={OTHER_APP}>{purchase.other}</SelectItem>
            </SelectContent>
        </Select>
    );
}

function CategoryDot({ color }: { color: string | null | undefined }) {
    return <i className="size-1.5 flex-none rounded-full" style={{ background: color ?? undefined }} />;
}

function CategoryField({ onPick, value }: { onPick: (id: string | null) => void; value: string | null }) {
    const { ledger } = useDashboard();
    const { purchase } = useIntlayer("dashboard-accounts");
    const categories = ledger.books.categories
        .filter((row) => row.deletedAt === null && !row.income && row.parentId === null)
        .toSorted((a, b) => a.sortOrder - b.sortOrder);
    const chosen = categories.find((row) => row.localId === value);
    const labelId = useId();
    return (
        <Field className="gap-1.5">
            <FieldLabel id={labelId}>{purchase.category}</FieldLabel>
            <Select
                items={categories.map((row) => ({ label: row.name, value: row.localId }))}
                onValueChange={onPick}
                value={value}
            >
                <SelectTrigger aria-labelledby={labelId}>
                    {chosen ? <CategoryDot color={chosen.color} /> : null}
                    <SelectValue placeholder={purchase.pick.value} />
                </SelectTrigger>
                <SelectContent>
                    {categories.map((row) => (
                        <SelectItem key={row.localId} value={row.localId}>
                            <CategoryDot color={row.color} />
                            {row.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    );
}

function AccountField({
    error,
    onAdd,
    onOther,
    onPick,
    value,
}: {
    error: boolean;
    onAdd: (app: InstallmentApp) => void;
    onOther: () => void;
    onPick: (id: string | null) => void;
    value: string | null;
}) {
    const { ledger } = useDashboard();
    const { purchase } = useIntlayer("dashboard-accounts");
    const cards = openAccounts(ledger.books).filter((row) => row.kind === "liability");
    const chosen = cards.find((row) => row.localId === value);
    const labelId = useId();
    return (
        <Field className="gap-1.5" data-invalid={error || undefined}>
            <FieldLabel id={labelId}>{purchase.account}</FieldLabel>
            {cards.length === 0 ? (
                <NoCardsSelect labelledBy={labelId} onAdd={onAdd} onOther={onOther} />
            ) : (
                <Select
                    items={cards.map((row) => ({ label: row.name, value: row.localId }))}
                    onValueChange={(next) => {
                        if (next !== null) {
                            onPick(next);
                        }
                    }}
                    value={value}
                >
                    <SelectTrigger
                        aria-invalid={error || undefined}
                        aria-labelledby={labelId}
                        className={error ? "border-destructive" : undefined}
                    >
                        {chosen ? <AccountTile account={accountLook(chosen)} size="sm" /> : null}
                        <SelectValue placeholder={purchase.pick.value} />
                    </SelectTrigger>
                    <SelectContent>
                        {cards.map((row) => (
                            <SelectItem key={row.localId} value={row.localId}>
                                <AccountTile account={accountLook(row)} size="sm" />
                                {row.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
            {error ? <FieldError className="text-destructive">{purchase.accountRequired}</FieldError> : null}
        </Field>
    );
}

function SummaryRow({ bold = false, label, value }: { bold?: boolean; label: ReactNode; value: ReactNode }) {
    return (
        <div
            className={`text-app-label flex min-h-9 items-center justify-between gap-3 border-b py-1.5 last:border-b-0 ${bold ? "font-semibold" : ""}`}
        >
            <span className={bold ? undefined : "text-muted-foreground"}>{label}</span>
            <span className="ml-auto shrink-0 font-mono tabular-nums">{value}</span>
        </div>
    );
}

function Summary({ currency, plan }: { currency: string; plan: ReturnType<typeof planPurchase> }) {
    const { purchase } = useIntlayer("dashboard-accounts");
    const { plan: planCopy } = useIntlayer("dashboard-installments");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const { ahead, paidNow, total } = plan;
    const [first] = ahead;
    const last = ahead.at(-1);
    // The future total is what is still owed after the upfront, so it sums the rows still ahead.
    const future = roundMoney(
        ahead.reduce((sum, row) => sum + row.amount, 0),
        decimalsFor(currency)
    );
    const sameEach = first !== undefined && ahead.every((row) => row.amount === first.amount);
    const dates = () => {
        if (!first || !last) {
            return null;
        }
        const from = date.day(dayKey(first.dueDate));
        return first === last ? from : purchase.range({ from, to: date.day(dayKey(last.dueDate)) }).value;
    };
    return (
        <div>
            <SummaryRow label={purchase.paidNow} value={money(paidNow, currency)} />
            {first ? (
                <>
                    <SummaryRow
                        label={purchase.thenMixed({ count: ahead.length })}
                        value={
                            sameEach
                                ? planCopy.each({
                                      amount: money(first.amount, currency),
                                      count: String(ahead.length),
                                  })
                                : money(future, currency)
                        }
                    />
                    <SummaryRow label={purchase.due} value={dates()} />
                </>
            ) : null}
            <SummaryRow bold label={purchase.total} value={money(total, currency)} />
        </div>
    );
}

// While a draft hides the Summary, the Each field's own warning explains it instead.
function eachInvalidOf(plan: ReturnType<typeof planPurchase>, pending: boolean): boolean {
    return !pending && (plan.over > 0 || plan.eachTooSmall);
}

function purchaseRows(
    ledger: Ledger,
    {
        categoryId,
        purchasedOn,
        schedule,
        ...draft
    }: Omit<PurchaseDraft, "categoryName" | "purchasedAt"> & { purchasedOn: Date | null }
) {
    const at = Date.now();
    return purchaseInInstallments(
        ledger,
        {
            ...draft,
            categoryId,
            categoryName: ledger.books.categories.find((row) => row.localId === categoryId)?.name ?? null,
            purchasedAt: purchasedOn ? startOfDay(ledger, dayKey(purchasedOn)) : at,
            // Due days are walls in the ledger's zone, which the browser's may not share.
            schedule: schedule.map((row) => ({ ...row, dueDate: new Date(startOfDay(ledger, dayKey(row.dueDate))) })),
        },
        () => crypto.randomUUID(),
        at
    );
}

function seededFees(
    ledger: Ledger,
    rows: readonly CommitRow[],
    {
        categoryId,
        currency,
        fees,
        note,
        paidBefore,
    }: { categoryId: string | null; currency: string; fees: PurchaseSeed["fees"]; note: string; paidBefore: number }
) {
    const plan = rows.find((row) => row.table === "installmentPlans");
    if (plan?.table !== "installmentPlans") {
        return [];
    }
    const at = Date.now();
    const view = { account: { id: plan.fields.accountId }, categoryId, currency, id: plan.localId };
    return fees.flatMap((fee) => {
        const due = rows.find((row) => row.table === "installments" && row.fields.sequence === fee.sequence);
        if (due?.table !== "installments") {
            return [];
        }
        const date = Math.min(due.fields.dueDate, at);
        const charged = feeRows(ledger, view, due.localId, { amount: fee.amount, date, note }, at);
        return fee.sequence <= paidBefore
            ? [...charged, outsidePayment(ledger.books, view, { amount: fee.amount, date }, crypto.randomUUID(), at)]
            : charged;
    });
}

export interface PurchaseValues {
    categoryId: string | null;
    count: number;
    each?: number | null;
    every: EveryOption;
    firstDueKey: string | null;
    name: string;
    picked: string | null;
    total: number | null;
    upfront: number | null;
}

function startFields(seed: PurchaseSeed | undefined, picked: string | null): PurchaseValues {
    return {
        categoryId: null,
        count: seed?.count ?? newInstallmentDraft(null).count,
        every: seed?.every ?? "days14",
        firstDueKey: seed ? dayKey(seed.firstDue) : null,
        name: "",
        picked,
        total: seed?.price ?? null,
        upfront: seed?.upfront || null,
    };
}

function stillScanned(
    seed: PurchaseSeed | undefined,
    form: Pick<PurchaseSeed, "count" | "every" | "price" | "upfront"> & {
        accountId: string | null;
        each: number | null;
        firstDueKey: string | null;
    }
) {
    const same =
        seed !== undefined &&
        seed.accountId === form.accountId &&
        seed.count === form.count &&
        seed.every === form.every &&
        seed.price === form.price &&
        seed.upfront === form.upfront &&
        form.each === null &&
        form.firstDueKey === dayKey(seed.firstDue);
    return same ? seed : null;
}

/** The custom count's text while it is being typed; empty means no value yet, not zero. */
function parseCount(text: string | null): number | null {
    if (text === null || text.trim() === "") {
        return null;
    }
    const value = Number(text);
    return Number.isFinite(value) ? Math.min(MAX_INSTALLMENT_COUNT, Math.max(1, Math.round(value))) : null;
}

function useCountField(initial: number) {
    const [count, setCount] = useState(initial);
    const [draft, setDraft] = useState<string | null>(null);
    const value = parseCount(draft) ?? count;
    const commit = () => {
        if (draft !== null) {
            setCount(value);
            setDraft(null);
        }
    };
    const preset = (next: number) => {
        setCount(next);
        setDraft(null);
    };
    return { commit, draft, preset, setDraft, value };
}

function PurchaseImportLink({
    blocked,
    label,
    onImport,
}: {
    blocked: boolean;
    label: ReactNode;
    onImport: () => void;
}) {
    if (blocked) {
        return null;
    }
    return (
        <Button
            className="text-muted-foreground hover:text-app-ink gap-1.5 self-center"
            onClick={onImport}
            size="sm"
            type="button"
            variant="ghost"
        >
            <Glyph icon={ImageAdd01Icon} size={16} />
            {label}
        </Button>
    );
}

function PurchaseFooter({
    cancelLabel,
    dim,
    disabled,
    formId,
    onCancel,
    saveLabel,
}: {
    cancelLabel: ReactNode;
    dim: boolean;
    disabled: boolean;
    formId: string;
    onCancel: () => void;
    saveLabel: ReactNode;
}) {
    return (
        <>
            <Button onClick={onCancel} type="button" variant="secondary">
                {cancelLabel}
            </Button>
            <Button
                className={dim ? "opacity-50" : undefined}
                disabled={disabled}
                form={formId}
                type="submit"
                variant="default"
            >
                {saveLabel}
            </Button>
        </>
    );
}

/** Records a purchase on a card or an installment app. The upfront is paid from outside: no other account moves. */
export function PurchaseForm({
    accountId,
    draft,
    onClose,
    onExited,
    onSwitch,
    open = true,
    seed,
}: {
    accountId?: string;
    draft?: PurchaseValues;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: AccountFlow) => void;
    open?: boolean;
    seed?: PurchaseSeed;
}) {
    const { ledger } = useDashboard();
    const { flows, purchase } = useIntlayer("dashboard-accounts");
    const { fee } = useIntlayer("dashboard-installments");
    const { money } = useDisplayFormat();
    const committer = useLedgerCommitter();
    const { reopen } = useAccountFlows();
    const locked = useProLocked();
    const live = ledger.books.accounts
        .filter((row) => row.deletedAt === null)
        .map((row) => ({ kind: row.kind ?? "asset", name: row.name }));
    const caps = fullAccountCaps(live, locked);
    const usage = freeLimitUsage(live);
    const id = useId();
    const cards = openAccounts(ledger.books).filter((row) => row.kind === "liability");
    const [start] = useState(
        () => draft ?? startFields(seed, seed?.accountId ?? accountId ?? cards[0]?.localId ?? null)
    );
    const [name, setName] = useState(start.name);
    const [categoryId, setCategoryId] = useState(start.categoryId);
    const [totalAmount, setTotalAmount] = useState(start.total);
    const [picked, setPicked] = useState(start.picked);
    const [upfrontAmount, setUpfrontAmount] = useState(start.upfront);
    const countField = useCountField(start.count);
    const [other, setOther] = useState(!PRESET_COUNTS.some((value) => value === start.count));
    const [eachAmount, setEachAmount] = useState(start.each);
    const [every, setEvery] = useState(start.every);
    const [firstDueKey, setFirstDueKey] = useState(start.firstDueKey);
    const [attempted, setAttempted] = useState(false);
    const [appBlocked, setAppBlocked] = useState(false);
    const priceDraft = useAmountDraft();
    const upfrontDraft = useAmountDraft();
    const eachDraft = useAmountDraft();
    const pending = anyPendingDraft(priceDraft, upfrontDraft, eachDraft);

    const everyLabels: Record<EveryOption, string> = {
        days14: purchase.everyDays14.value,
        days15: purchase.everyDays15.value,
        fifteenthAndLast: purchase.everyFifteenthAndLast.value,
        firstAndSixteenth: purchase.everyFirstAndSixteenth.value,
        monthly: purchase.everyMonthly.value,
        weekly: purchase.everyWeekly.value,
    };
    const account = cards.find((row) => row.localId === picked) ?? null;
    const currency = account?.currency ?? ledger.currency;
    // Every figure follows the card's currency, so a new card restates all three at its precision.
    useOnChange([currency], () => {
        const restated = (value: number | null) => (value === null ? null : roundMoney(value, decimalsFor(currency)));
        const restatedEach = (value: number | null | undefined) => (value === undefined ? undefined : restated(value));
        setTotalAmount((last) => restated(last));
        setUpfrontAmount((last) => restated(last));
        setEachAmount((last) => restatedEach(last));
    });
    const price = totalAmount ?? 0;
    const upfront = upfrontAmount ?? 0;
    const each = eachAmount ?? null;
    const scanned = stillScanned(seed, {
        accountId: picked,
        count: countField.value,
        each,
        every,
        firstDueKey,
        price,
        upfront,
    });
    const plan = planPurchase({
        count: countField.value,
        currency,
        each,
        edits: scanned?.edits,
        every,
        firstDue: firstDueKey === null ? null : fromKey(firstDueKey),
        now: new Date(ledger.now),
        paidBefore: scanned?.paidBefore ?? null,
        price,
        purchaseDay: scanned?.purchaseDay ?? null,
        upfront,
    });
    const blocked = plan.over > 0 || plan.upfrontTooHigh;
    const eachInvalid = eachInvalidOf(plan, pending);
    let eachError: ReactNode;
    if (plan.eachTooSmall) {
        eachError = purchase.eachTooSmall;
    } else if (plan.over > 0) {
        eachError = purchase.overPrice({ amount: money(plan.over, currency) });
    }
    const nameMissing = name.trim() === "";

    const addApp = (app: InstallmentApp) => {
        if (caps.installmentApps) {
            setAppBlocked(true);
            return;
        }
        setAppBlocked(false);
        const row = createdAccount(
            ledger.books,
            {
                creditLimit: null,
                currency: app.currency,
                customColor: null,
                emoji: null,
                icon: null,
                imageColor: null,
                imageKey: logoIdentity(app.domain).imageKey,
                kind: "liability",
                name: app.label,
                paymentDay: null,
                statementDay: null,
            },
            0,
            crypto.randomUUID(),
            Date.now()
        );
        setPicked(row.localId);
        void committer.commit([row], { failed: flows.saveFailed.value }).then((saved) => {
            if (!saved) {
                setPicked((now) => (now === row.localId ? null : now));
            }
        });
    };

    const createCard = () => {
        if (caps.accounts) {
            onClose();
            openPaywall("accounts");
            return;
        }
        onSwitch({ kind: "create", type: "card" });
    };

    const save = () => {
        countField.commit();
        setAttempted(true);
        if (nameMissing || !account || !plan.schedule || blocked) {
            return;
        }
        const rows = purchaseRows(ledger, {
            accountId: account.localId,
            categoryId,
            currency,
            name: name.trim(),
            paidBefore: plan.paidBefore,
            price,
            purchasedOn: plan.purchasedOn,
            schedule: plan.schedule,
        });
        const fees = scanned
            ? seededFees(ledger, rows, {
                  categoryId,
                  currency,
                  fees: scanned.fees,
                  note: fee.note({ order: name.trim() }).value,
                  paidBefore: plan.paidBefore,
              })
            : [];
        void committer.commit([...rows, ...fees], { failed: purchase.saveFailed.value }).then((saved) => {
            if (!saved) {
                reopen({
                    accountId,
                    draft: {
                        categoryId,
                        count: countField.value,
                        each: eachAmount,
                        every,
                        firstDueKey,
                        name,
                        picked,
                        total: totalAmount,
                        upfront: upfrontAmount,
                    },
                    kind: "purchase",
                    seed,
                });
            }
        });
        onClose();
    };

    return (
        <DialogFrame
            footer={
                <PurchaseFooter
                    cancelLabel={flows.cancel}
                    dim={pending}
                    disabled={blocked || plan.eachTooSmall}
                    formId={id}
                    onCancel={onClose}
                    saveLabel={purchase.save}
                />
            }
            onOpenChange={(next) => (next ? null : onClose())}
            onOpenChangeComplete={(next) => (next ? null : onExited?.())}
            open={open}
            title={purchase.title}
        >
            <form
                className="flex flex-col gap-3.5"
                id={id}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field className="gap-1.5" data-invalid={(attempted && nameMissing) || undefined}>
                        <FieldLabel htmlFor={`${id}-name`}>{purchase.for}</FieldLabel>
                        <Input
                            aria-invalid={(attempted && nameMissing) || undefined}
                            id={`${id}-name`}
                            onChange={(event) => setName(event.target.value)}
                            placeholder={purchase.forPlaceholder.value}
                            ref={focusNode}
                            value={name}
                        />
                        {attempted && nameMissing ? (
                            <FieldError className="text-destructive">{purchase.nameRequired}</FieldError>
                        ) : null}
                    </Field>
                    <CategoryField onPick={setCategoryId} value={categoryId} />
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <AccountField
                        error={attempted && !account}
                        onAdd={addApp}
                        onOther={createCard}
                        onPick={(next) => {
                            setPicked(next);
                            setAppBlocked(false);
                        }}
                        value={picked}
                    />
                    <InstallmentsField
                        draft={countField.draft}
                        label={purchase.count.value}
                        onBlur={countField.commit}
                        onChangeDraft={countField.setDraft}
                        onOther={() => setOther(true)}
                        onPreset={(value) => {
                            countField.preset(value);
                            setOther(false);
                        }}
                        other={other}
                        otherLabel={purchase.other}
                        otherValue={OTHER_COUNT}
                        value={countField.value}
                    />
                </div>
                <MoneyGroup
                    amount={totalAmount}
                    codes={[currency]}
                    currency={currency}
                    error={attempted && price <= 0 ? purchase.totalRequired : undefined}
                    invalid={attempted && price <= 0}
                    label={purchase.total}
                    onAmount={setTotalAmount}
                    onDraft={priceDraft.report}
                />
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <MoneyGroup
                        amount={upfrontAmount}
                        codes={[currency]}
                        currency={currency}
                        error={plan.upfrontTooHigh ? purchase.upfrontTooHigh : undefined}
                        invalid={plan.upfrontTooHigh}
                        label={purchase.upfront}
                        onAmount={setUpfrontAmount}
                        onDraft={upfrontDraft.report}
                    />
                    <MoneyGroup
                        amount={eachAmount === undefined ? plan.split : eachAmount}
                        codes={[currency]}
                        currency={currency}
                        error={eachError}
                        invalid={eachInvalid}
                        label={purchase.each}
                        onAmount={(next) => setEachAmount(next === plan.split ? undefined : next)}
                        onBlur={() => {
                            if (eachAmount === null) {
                                setEachAmount(undefined);
                            }
                        }}
                        onDraft={eachDraft.report}
                    />
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field className="gap-1.5">
                        <FieldLabel id={`${id}-every`}>{purchase.every}</FieldLabel>
                        <Select
                            items={EVERY_ORDER.map((value) => ({ label: everyLabels[value], value }))}
                            onValueChange={(next) => {
                                const pickedEvery = EVERY_ORDER.find((value) => value === next);
                                if (pickedEvery) {
                                    setEvery(pickedEvery);
                                }
                            }}
                            value={every}
                        >
                            <SelectTrigger aria-labelledby={`${id}-every`}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {EVERY_ORDER.map((value) => (
                                    <SelectItem key={value} value={value}>
                                        {everyLabels[value]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field className="gap-1.5">
                        <FieldLabel id={`${id}-first-due`}>{purchase.firstDue}</FieldLabel>
                        <DateField
                            labelledBy={`${id}-first-due`}
                            onValue={setFirstDueKey}
                            value={dayKey(plan.firstDue)}
                        />
                    </Field>
                </div>
                {pending || blocked || plan.eachTooSmall ? null : <Summary currency={currency} plan={plan} />}
                <PurchaseImportLink
                    blocked={blocked}
                    label={purchase.importScreenshot}
                    onImport={() => onSwitch({ accountId: picked ?? undefined, kind: "scan" })}
                />
            </form>
            {appBlocked ? (
                <CapStatus
                    count={usage.installmentApps}
                    onGetPro={() => {
                        onClose();
                        openPaywall("installment_apps");
                    }}
                    trigger="installment_apps"
                />
            ) : null}
        </DialogFrame>
    );
}
