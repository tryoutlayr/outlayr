import ImageAdd01Icon from "@hugeicons/core-free-icons/ImageAdd01Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { freeLimitUsage, fullAccountCaps } from "@outlayr/money/free-limits";
import { EVERY_ORDER, MAX_INSTALLMENT_COUNT, newInstallmentDraft } from "@outlayr/money/installment-draft";
import type { EveryOption } from "@outlayr/money/installment-draft";
import type { InstallmentApp } from "@outlayr/money/institution-map";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { CapStatus } from "@/components/dashboard/paywall/cap-copy";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { anyPendingDraft, useAmountDraft } from "@/components/ui/amount-draft";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useProLocked } from "@/lib/account-state";
import { createdAccount } from "@/lib/account-writes";
import { openAccounts, startOfDay } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import type { PurchaseSeed } from "@/lib/installment-scan";
import { feeRows, outsidePayment } from "@/lib/installment-writes";
import { track } from "@/lib/launch-analytics";
import type { CommitRow } from "@/lib/ledger-committer";
import { tagBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";
import { planPurchase, purchaseInInstallments } from "@/lib/plan-writes";
import type { PurchaseDraft } from "@/lib/plan-writes";
import { draftTagRows } from "@/lib/tag-draft";
import type { DraftTag } from "@/lib/tag-draft";
import { cn } from "@/lib/utils";

import { useAccountFlows, useLedgerDb } from "./flows";
import type { AccountFlow } from "./flows";
import { Glyph } from "./glyph";
import { logoIdentity } from "./identity-picker";
import { AccountChip, CategoryChip, TagsChip } from "./purchase-chips";
import { PurchaseAmountField } from "./purchase-money";
import { PurchaseSchedule } from "./purchase-schedule";
import { dayKey, placeholderDueDays, purchaseDates } from "./purchase-schedule-math";
import { PurchaseShell } from "./purchase-shell";

export const PRESET_COUNTS = [3, 4, 6, 12, 18] as const;
export const OTHER_COUNT = "other";

export function InstallmentsControl({
    draft,
    label,
    onBlur,
    onChangeDraft,
    onOther,
    onPreset,
    other,
    otherLabel,
    otherValue,
    prompt,
    value,
}: {
    draft: string | null;
    label: ReactNode;
    onBlur: () => void;
    onChangeDraft: (text: string) => void;
    onOther: () => void;
    onPreset: (value: number) => void;
    other: boolean;
    otherLabel: ReactNode;
    otherValue: string;
    prompt: ReactNode;
    value: number;
}) {
    const inputId = useId();
    const [focusInput, setFocusInput] = useState(false);
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-app-label text-app-ink font-medium" id={`${inputId}-label`}>
                {label}
            </span>
            <ToggleGroup
                aria-labelledby={`${inputId}-label`}
                className="w-full"
                onValueChange={(next) => {
                    const [picked] = next;
                    if (picked === undefined) {
                        return;
                    }
                    if (picked === otherValue) {
                        setFocusInput(true);
                        onOther();
                        return;
                    }
                    const nextCount = Number(picked);
                    if (PRESET_COUNTS.some((count) => count === nextCount)) {
                        onPreset(nextCount);
                    }
                }}
                value={other ? [otherValue] : [String(value)]}
                variant="segmented"
            >
                {PRESET_COUNTS.map((count) => (
                    <ToggleGroupItem className="h-8 font-mono tabular-nums" key={count} value={String(count)}>
                        {count}
                    </ToggleGroupItem>
                ))}
                <ToggleGroupItem className="h-8" value={otherValue}>
                    {otherLabel}
                </ToggleGroupItem>
            </ToggleGroup>
            {other ? (
                <div className="mt-0.5 flex items-center justify-between gap-3">
                    <label className="text-app-label text-app-ink font-medium" htmlFor={inputId}>
                        {prompt}
                    </label>
                    <Input
                        autoFocus={focusInput}
                        className="h-app-control w-24 [appearance:textfield] text-right font-mono tabular-nums max-sm:w-[84px] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        id={inputId}
                        inputMode="numeric"
                        max={MAX_INSTALLMENT_COUNT}
                        min={1}
                        onBlur={() => {
                            setFocusInput(false);
                            onBlur();
                        }}
                        onChange={(event) => onChangeDraft(event.target.value)}
                        type="number"
                        value={draft ?? String(value)}
                    />
                </div>
            ) : null}
        </div>
    );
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
    tags: readonly DraftTag[];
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
        tags: [],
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

export function useCountField(initial: number) {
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

function ImportAction({ label, onImport }: { label: ReactNode; onImport: () => void }) {
    return (
        <Button
            className="text-app-ink hover:bg-app-fill gap-1.5 px-2 font-normal"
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

export function PurchaseFooter({
    cancelLabel,
    disabled,
    formId,
    onCancel,
    saveLabel,
}: {
    cancelLabel: ReactNode;
    disabled: boolean;
    formId: string;
    onCancel: () => void;
    saveLabel: ReactNode;
}) {
    return (
        <>
            <Button className="min-w-[88px]" onClick={onCancel} type="button" variant="secondary">
                {cancelLabel}
            </Button>
            <Button className="min-w-[88px]" disabled={disabled} form={formId} type="submit" variant="default">
                {saveLabel}
            </Button>
        </>
    );
}

function everyLabelsOf(purchase: ReturnType<typeof useIntlayer<"dashboard-accounts">>["purchase"]) {
    const labels: Record<EveryOption, string> = {
        days14: purchase.everyDays14.value,
        days15: purchase.everyDays15.value,
        fifteenthAndLast: purchase.everyFifteenthAndLast.value,
        firstAndSixteenth: purchase.everyFirstAndSixteenth.value,
        monthly: purchase.everyMonthly.value,
        weekly: purchase.everyWeekly.value,
    };
    return labels;
}

function flagsOf({
    attempted,
    eachDraftPending,
    nameMissing,
    plan,
    price,
    priceDraftPending,
    upfrontDraftPending,
}: {
    attempted: boolean;
    eachDraftPending: boolean;
    nameMissing: boolean;
    plan: ReturnType<typeof planPurchase>;
    price: number;
    priceDraftPending: boolean;
    upfrontDraftPending: boolean;
}) {
    const blocked = plan.over > 0 || plan.upfrontTooHigh;
    return {
        blocked,
        eachInvalid: !eachDraftPending && (plan.over > 0 || plan.eachTooSmall),
        nameInvalid: attempted && nameMissing,
        totalInvalid: attempted && price <= 0 && !priceDraftPending,
        upfrontInvalid: !upfrontDraftPending && plan.upfrontTooHigh,
    };
}

export function PurchaseContext({
    account,
    categoryId,
    id,
    name,
    nameInvalid,
    onCategory,
    onName,
    onTags,
    tags,
}: {
    account: ReactNode;
    categoryId: string | null;
    id: string;
    name: string;
    nameInvalid: boolean;
    onCategory: (id: string | null) => void;
    onName: (name: string) => void;
    onTags: (tags: DraftTag[]) => void;
    tags: readonly DraftTag[];
}) {
    const { purchase } = useIntlayer("dashboard-accounts");
    return (
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <Field className="min-w-0 flex-1 gap-1" data-invalid={nameInvalid || undefined}>
                <FieldLabel className="sr-only" htmlFor={`${id}-name`}>
                    {purchase.for}
                </FieldLabel>
                <Input
                    aria-invalid={nameInvalid || undefined}
                    className={cn(
                        "text-app-heading placeholder:text-muted-foreground focus-visible:border-app-tint h-auto rounded-none border-0 bg-transparent px-0 leading-tight font-medium tracking-[-0.035em] shadow-none placeholder:font-medium focus-visible:ring-0",
                        nameInvalid &&
                            "border-app-warn bg-app-input ring-app-warn/20 focus-visible:border-app-warn focus-visible:ring-app-warn/20 h-app-control rounded-app-sm border px-2.5 leading-normal ring-3"
                    )}
                    id={`${id}-name`}
                    onChange={(event) => onName(event.target.value)}
                    placeholder={purchase.forPlaceholder.value}
                    value={name}
                />
                {nameInvalid ? <FieldError>{purchase.nameRequired}</FieldError> : null}
            </Field>
            <div className="flex min-w-0 items-start gap-2.5 max-sm:justify-between">
                {account}
                <span aria-hidden className="bg-app-rule mt-[11px] h-3.5 w-px flex-none max-sm:mt-[15px]" />
                <CategoryChip onPick={onCategory} value={categoryId} />
                <span aria-hidden className="bg-app-rule mt-[11px] h-3.5 w-px flex-none max-sm:mt-[15px]" />
                <TagsChip onTags={onTags} tags={tags} />
            </div>
        </div>
    );
}

function PurchaseAmounts({
    currency,
    eachAmount,
    eachDraft,
    eachInvalid,
    onEach,
    onEachBlur,
    onUpfront,
    plan,
    requiredMessage,
    upfrontAmount,
    upfrontDraft,
    upfrontInvalid,
}: {
    currency: string;
    eachAmount: number | null | undefined;
    eachDraft: { pending: boolean; report: (pending: boolean) => void };
    eachInvalid: boolean;
    onEach: (value: number | null) => void;
    onEachBlur: () => void;
    onUpfront: (value: number | null) => void;
    plan: ReturnType<typeof planPurchase>;
    requiredMessage: ReactNode;
    upfrontAmount: number | null;
    upfrontDraft: { pending: boolean; report: (pending: boolean) => void };
    upfrontInvalid: boolean;
}) {
    const { purchase } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    let eachError: ReactNode;
    if (plan.eachTooSmall) {
        eachError = purchase.eachTooSmall;
    } else if (plan.over > 0) {
        eachError = purchase.overPrice({ amount: money(plan.over, currency) });
    }
    return (
        <div className="grid grid-cols-2 gap-3 max-sm:gap-2.5">
            <PurchaseAmountField
                amount={upfrontAmount}
                currency={currency}
                error={upfrontInvalid ? purchase.upfrontTooHigh : undefined}
                invalid={upfrontInvalid}
                label={purchase.upfront}
                onAmount={onUpfront}
                onDraft={upfrontDraft.report}
                requiredMessage={requiredMessage}
            />
            <PurchaseAmountField
                amount={eachAmount === undefined ? plan.split : eachAmount}
                currency={currency}
                error={eachDraft.pending ? undefined : eachError}
                invalid={eachInvalid}
                label={purchase.each}
                onAmount={onEach}
                onBlur={onEachBlur}
                onDraft={eachDraft.report}
                requiredMessage={requiredMessage}
            />
        </div>
    );
}

export function PurchaseTiming({
    dueLabel,
    every,
    firstDue,
    id,
    onEvery,
    onFirstDue,
}: {
    dueLabel?: ReactNode;
    every: EveryOption;
    firstDue: string;
    id: string;
    onEvery: (every: EveryOption) => void;
    onFirstDue: (day: string) => void;
}) {
    const { purchase } = useIntlayer("dashboard-accounts");
    const everyLabels = everyLabelsOf(purchase);
    return (
        <div className="grid grid-cols-2 gap-3 max-sm:gap-2.5">
            <Field className="min-w-0 gap-1.5">
                <FieldLabel className="text-app-label" id={`${id}-every`}>
                    {purchase.every}
                </FieldLabel>
                <Select
                    items={EVERY_ORDER.map((value) => ({ label: everyLabels[value], value }))}
                    onValueChange={(next) => {
                        const pickedEvery = EVERY_ORDER.find((value) => value === next);
                        if (pickedEvery) {
                            onEvery(pickedEvery);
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
            <Field className="min-w-0 gap-1.5">
                <FieldLabel className="text-app-label" id={`${id}-first-due`}>
                    {dueLabel ?? purchase.firstDue}
                </FieldLabel>
                <DateField labelledBy={`${id}-first-due`} onValue={onFirstDue} value={firstDue} />
            </Field>
        </div>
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
    const copy = useIntlayer("dashboard-purchase");
    const { fee } = useIntlayer("dashboard-installments");
    const committer = useLedgerCommitter();
    const db = useLedgerDb();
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
    const [tags, setTags] = useState(start.tags);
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
    const { firstDue, now: today } = purchaseDates(ledger.today, firstDueKey);
    const plan = planPurchase({
        count: countField.value,
        currency,
        each,
        edits: scanned?.edits,
        every,
        firstDue,
        now: today,
        paidBefore: scanned?.paidBefore ?? null,
        price,
        purchaseDay: scanned?.purchaseDay ?? null,
        upfront,
    });
    const nameMissing = name.trim() === "";
    const { blocked, eachInvalid, nameInvalid, totalInvalid, upfrontInvalid } = flagsOf({
        attempted,
        eachDraftPending: eachDraft.pending,
        nameMissing,
        plan,
        price,
        priceDraftPending: priceDraft.pending,
        upfrontDraftPending: upfrontDraft.pending,
    });
    const showSchedule = !pending && !blocked && !plan.eachTooSmall;
    const saveDisabled = !showSchedule;
    const empty = price <= 0;
    const placeholderDays = empty
        ? placeholderDueDays({
              count: countField.value,
              currency,
              every,
              firstDue,
              purchaseDay: today,
          })
        : [];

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
        if (pending || nameMissing || !account || !plan.schedule || blocked || plan.eachTooSmall) {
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
        const charge = rows.find((row) => row.table === "transactions");
        const links = charge ? draftTagRows(tagBooks(db), charge.localId, tags, Date.now()) : [];
        void committer.commit([...rows, ...fees, ...links], { failed: purchase.saveFailed.value }).then((saved) => {
            if (saved) {
                track({
                    event: "installment_plan_saved",
                    properties: { mode: "create", source: seed ? "scan" : "form" },
                });
                return;
            }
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
                    tags,
                    total: totalAmount,
                    upfront: upfrontAmount,
                },
                kind: "purchase",
                seed,
            });
        });
        onClose();
    };

    return (
        <PurchaseShell
            footer={
                <PurchaseFooter
                    cancelLabel={flows.cancel}
                    disabled={saveDisabled}
                    formId={id}
                    onCancel={onClose}
                    saveLabel={purchase.save}
                />
            }
            footerLead={
                blocked ? null : (
                    <ImportAction
                        label={copy.importScreenshot}
                        onImport={() => onSwitch({ accountId: picked ?? undefined, kind: "scan" })}
                    />
                )
            }
            headerAction={
                blocked ? null : (
                    <ImportAction
                        label={copy.importShort}
                        onImport={() => onSwitch({ accountId: picked ?? undefined, kind: "scan" })}
                    />
                )
            }
            note={scanned ? copy.fromScreenshot : undefined}
            onClose={onClose}
            onExited={onExited}
            open={open}
            title={purchase.title}
        >
            <form
                className="flex min-w-0 flex-col gap-4 max-sm:gap-3"
                id={id}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                <PurchaseAmountField
                    amount={totalAmount}
                    autoFocus
                    currency={currency}
                    error={totalInvalid ? purchase.totalRequired : undefined}
                    hero
                    invalid={totalInvalid}
                    label={purchase.total}
                    onAmount={setTotalAmount}
                    onDraft={priceDraft.report}
                    requiredMessage={copy.amountIncomplete}
                />
                <PurchaseContext
                    account={
                        <AccountChip
                            cards={cards}
                            error={attempted && !account}
                            onAdd={addApp}
                            onOther={createCard}
                            onPick={(next) => {
                                setPicked(next);
                                setAppBlocked(false);
                            }}
                            value={picked}
                        />
                    }
                    categoryId={categoryId}
                    id={id}
                    name={name}
                    nameInvalid={nameInvalid}
                    onCategory={setCategoryId}
                    onName={setName}
                    onTags={setTags}
                    tags={tags}
                />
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
                <InstallmentsControl
                    draft={countField.draft}
                    label={purchase.count}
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
                    prompt={copy.numberOfInstallments}
                    value={countField.value}
                />
                <PurchaseAmounts
                    currency={currency}
                    eachAmount={eachAmount}
                    eachDraft={eachDraft}
                    eachInvalid={eachInvalid}
                    onEach={(next) => setEachAmount(next === plan.split ? undefined : next)}
                    onEachBlur={() => {
                        if (eachAmount === null) {
                            setEachAmount(undefined);
                        }
                    }}
                    onUpfront={setUpfrontAmount}
                    plan={plan}
                    requiredMessage={copy.amountIncomplete}
                    upfrontAmount={upfrontAmount}
                    upfrontDraft={upfrontDraft}
                    upfrontInvalid={upfrontInvalid}
                />
                <PurchaseTiming
                    every={every}
                    firstDue={dayKey(plan.firstDue)}
                    id={id}
                    onEvery={setEvery}
                    onFirstDue={setFirstDueKey}
                />
                {showSchedule ? (
                    <PurchaseSchedule
                        count={countField.value}
                        currency={currency}
                        empty={empty}
                        placeholderDays={placeholderDays}
                        plan={plan}
                        price={price}
                    />
                ) : null}
            </form>
        </PurchaseShell>
    );
}
