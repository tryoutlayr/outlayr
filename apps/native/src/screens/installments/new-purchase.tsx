import { toAccountKind } from "@outlayr/money/account-kind";
import { draftSchedule, rescheduled, upfrontOf } from "@outlayr/money/installment-draft";
import type { InstallmentDraft } from "@outlayr/money/installment-draft";
import { startingDraft, withoutSaidAmounts, withSaidTerms } from "@outlayr/money/installment-start";
import type { SaidTerms } from "@outlayr/money/installment-start";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { Href } from "expo-router";
import { useRef, useState } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import type { Account } from "@/data/accounts-core";
import { getCategoryById } from "@/data/categories-core";
import type { Category } from "@/data/categories-core";
import { lastPlanRows, paymentRate } from "@/data/installment-reads";
import type { PaymentSource } from "@/data/installments-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { paymentSource, paymentSources } from "@/domain/installment-payment";
import { minorUnitsFor } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { voidAppFlowCommand } from "@/state/entry-commands";
import { rememberSavedEntry, writeTagPicks } from "@/state/entry-commit";
import type { TagPicks } from "@/state/entry-commit";
import { placeOrder } from "@/state/installment-orders";
import { askForPaymentAlerts } from "@/state/surfaces-commands";
import { useAtomCommand } from "@/state/use-atom-command";

import { NewPurchasePlan } from "./new-purchase-plan";
import { PurchaseToolbar } from "./new-purchase-toolbar";
import { PurchaseTotal } from "./new-purchase-total";
import { NewPurchaseWhere } from "./new-purchase-where";
import { useScreenshotImport } from "./use-screenshot-import";

type Step = "plan" | "total" | "where";

interface NewInstallmentPurchaseProps {
    accountId?: string;
    amount?: number;
    categoryId?: string;
    currency?: string;
    day?: Date;
    name?: string;
    onDirtyChange: (dirty: boolean) => void;
    onDone: () => void;
    onHandOff: (href: Href) => void;
    tags?: TagPicks;
    terms: SaidTerms;
}

const NO_TAGS: TagPicks = { pendingNames: [], tagIds: [] };

export function NewInstallmentPurchase({
    accountId,
    amount,
    categoryId,
    currency,
    day,
    name: initialName,
    onDirtyChange,
    onDone,
    onHandOff,
    tags: initialTags = NO_TAGS,
    terms,
}: NewInstallmentPurchaseProps) {
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const t = useTranslation();
    const runFlow = useAtomCommand(voidAppFlowCommand);
    const bankAccounts = useBankAccounts(db);
    const scan = useScreenshotImport(undefined, onHandOff);
    const [account, setAccount] = useState<Account | null>(
        () => bankAccounts.find((row) => row.id === accountId && toAccountKind(row.kind) === "liability") ?? null
    );
    const prefill = amount !== undefined && Number.isFinite(amount) && amount > 0 ? amount : undefined;
    // With no currency of its own, a link that names the account is in the account's.
    const [statedIn] = useState(() => currency ?? account?.currency);
    const fits = (planCurrency: string) => statedIn === undefined || statedIn === planCurrency;
    // Null until a price is typed.
    const [typed, setTyped] = useState<string | null>(null);
    // A link states its amounts in its own currency; reinterpreting them in the account's would change the price.
    const stated =
        prefill === undefined || account === null || !fits(account.currency)
            ? ""
            : numberToNumpad(prefill, minorUnitsFor(account.currency));
    const amountText = typed ?? stated;

    const fundingFor = (picked: Account) =>
        paymentSources(bankAccounts, picked.id).find((row) => toAccountKind(row.kind) !== "liability")?.id ?? null;

    const termsFor = (picked: Account) => startingDraft(picked, lastPlanRows(db, picked.id), fundingFor(picked));

    const [starting, setStarting] = useState(() => (account === null ? null : termsFor(account)));
    const [said, setSaid] = useState(terms);
    // Null until its amounts are changed by hand: until then they follow the price, which can still change.
    const [edited, setEdited] = useState<InstallmentDraft | null>(null);
    const [step, setStep] = useState<Step>(() => {
        if (account === null) {
            return "where";
        }
        return amountText === "" ? "total" : "plan";
    });
    const [category, setCategory] = useState<Category | null>(() => {
        if (categoryId === undefined) {
            return null;
        }
        const row = getCategoryById(db, categoryId);
        return row !== null && !row.income ? row : null;
    });
    const [name, setName] = useState(initialName ?? "");
    const [tags, setTags] = useState(initialTags);
    const [problem, setProblem] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [touched, setTouched] = useState(false);
    const [forward, setForward] = useState(true);
    const [purchaseDay, setPurchaseDay] = useState(() => day ?? new Date());
    const [contentHeight, setContentHeight] = useState<number | null>(null);
    // Set before React re-renders, so two taps inside one commit cannot both place an order.
    const placing = useRef(false);

    useMirror([touched], () => {
        onDirtyChange(touched);
    });

    const total = numpadToNumber(amountText);
    const draft =
        edited ??
        (account === null || starting === null
            ? null
            : withSaidTerms(
                  starting,
                  fits(account.currency) ? said : withoutSaidAmounts(said),
                  total,
                  account.currency
              ));
    const funding = account === null ? [] : paymentSources(bankAccounts, account.id);

    const pick = (picked: Account) => {
        setTouched(true);
        setProblem(null);
        setForward(true);
        if (account !== null && account.currency !== picked.currency) {
            setTyped(null);
        }
        setAccount(picked);
        setStarting(termsFor(picked));
        setSaid(terms);
        setEdited(null);
        setStep("total");
    };

    const change = (next: InstallmentDraft) => {
        setTouched(true);
        setProblem(null);
        const { count, each, every, upfront, ...rest } = next;
        const sameAmounts = count === draft?.count && each === draft.each && upfront === draft.upfront;
        if (edited === null && starting !== null && sameAmounts) {
            setStarting({ ...starting, ...rest });
            setSaid({ ...said, every });
            return;
        }
        setEdited(next);
    };

    const back = () => {
        setForward(false);
        setStep(step === "plan" ? "total" : "where");
    };

    const next = () => {
        if (!(total > 0)) {
            return;
        }
        setTouched(true);
        setProblem(null);
        setForward(true);
        setStep("plan");
    };

    const save = () => {
        if (account === null || draft === null || category === null || saving || placing.current || !(total > 0)) {
            return;
        }
        const schedule = draftSchedule(draft, total, purchaseDay, account.currency, zone);
        if (schedule === null) {
            setProblem(t("installments.nothingLeft"));
            return;
        }
        const upfrontAmount = upfrontOf(draft, total, account.currency);
        const source = funding.find((row) => row.id === draft.upfrontAccountId) ?? null;
        let upfrontSource: PaymentSource | null | undefined;
        if (upfrontAmount > 0) {
            upfrontSource =
                source === null
                    ? null
                    : (paymentSource(
                          upfrontAmount,
                          source,
                          account.currency,
                          paymentRate(db, source.currency, account.currency, purchaseDay)
                      ) ?? undefined);
        }
        if (upfrontAmount > 0 && upfrontSource === undefined) {
            setProblem(t("installments.noRate"));
            return;
        }
        setProblem(null);
        placing.current = true;
        setSaving(true);
        const flow = placeOrder(
            db,
            {
                draft,
                inSameTransaction: (id) => writeTagPicks(db, id, tags),
                price: total,
                purchase: {
                    accountId: account.id,
                    amount: total,
                    categoryId: category.id,
                    currency: account.currency,
                    date: purchaseDay,
                    details: null,
                    income: false,
                    note: name.trim(),
                },
                upfront: schedule.some((row) => row.sequence === 0) ? upfrontSource : undefined,
            },
            [],
            {
                onFeesFailed: () =>
                    notifyFailure({ body: t("installments.failedBody"), title: t("installments.failedTitle") }),
                onOrdered: () => undefined,
            },
            "form"
        ).pipe(
            Effect.tap((id) => rememberSavedEntry(db, account.id, { id, merchant: name.trim() })),
            Effect.tapCause((cause) => Effect.logError("Failed to place the installment purchase", cause)),
            Effect.catch(() => Effect.succeed(null))
        );
        void runFlow(flow).then((result) => {
            if (AsyncResult.isSuccess(result) && result.value !== null) {
                askForPaymentAlerts(db);
                onDone();
                return;
            }
            placing.current = false;
            setSaving(false);
            setProblem(t("installments.failedBody"));
        });
    };

    if (step === "where" || account === null) {
        return (
            <>
                <PurchaseToolbar contentHeight={contentHeight} title={t("installments.new.where")} />
                <NewPurchaseWhere
                    accounts={bankAccounts}
                    onContentHeight={setContentHeight}
                    onPick={pick}
                    onScan={scan}
                    selectedId={account?.id ?? null}
                />
            </>
        );
    }

    if (step === "total" || draft === null) {
        return (
            <>
                <PurchaseToolbar contentHeight={contentHeight} onBack={back} title={t("installments.new.total")} />
                <PurchaseTotal
                    currency={account.currency}
                    forward={forward}
                    onChange={(nextText) => {
                        setTouched(true);
                        setProblem(null);
                        setTyped(nextText);
                    }}
                    onContentHeight={setContentHeight}
                    onNext={next}
                    ready={total > 0}
                    value={amountText}
                />
            </>
        );
    }

    return (
        <>
            <PurchaseToolbar contentHeight={contentHeight} onBack={back} title={t("installments.new.plan")} />
            <NewPurchasePlan
                account={account}
                amount={total}
                category={category}
                db={db}
                draft={draft}
                funding={funding}
                name={name}
                onContentHeight={setContentHeight}
                onCategory={(picked) => {
                    setTouched(true);
                    setCategory(picked);
                }}
                onDraft={change}
                onName={(nextName) => {
                    setTouched(true);
                    setName(nextName);
                }}
                onPurchaseDay={(picked) => {
                    setTouched(true);
                    setPurchaseDay(picked);
                    const bought = zonedCalendar(zone).startOfLocalDay(picked.getTime());
                    const dues = [draft.firstDue, ...Object.values(draft.edits).map((edit) => edit.dueDate)];
                    // Nothing is due before it is bought, so due days left behind follow the purchase again.
                    if (dues.some((due) => due && due.getTime() < bought)) {
                        change(rescheduled(draft, { firstDue: null }));
                    }
                }}
                onSave={save}
                onTags={(nextTags) => {
                    setTouched(true);
                    setTags(nextTags);
                }}
                problem={problem}
                purchaseDay={purchaseDay}
                saving={saving}
                tags={tags}
            />
        </>
    );
}
