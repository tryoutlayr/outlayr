import { RegistryContext } from "@effect/atom-react/RegistryContext";
import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { isPerson, toAccountKind } from "@outlayr/money/account-kind";
import type { AccountKind } from "@outlayr/money/account-kind";
import { movedDue } from "@outlayr/money/card-statement";
import { paymentToFinish } from "@outlayr/money/debt-interest";
import { isInstallmentAppAccount } from "@outlayr/money/institution-map";
import { loanDueDate, scheduledLoanBalance } from "@outlayr/money/loan";
import type { LoanTerms } from "@outlayr/money/loan";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useForm, useSelector } from "@tanstack/react-form";
import * as Cause from "effect/Cause";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { use, useRef, useState } from "react";
import { Alert, Keyboard } from "react-native";

import { holdAfterSuccess, pressSubmit } from "@/components/form/submit-guard";
import { useAppSettings } from "@/contexts/display-settings-context";
import {
    useIdentityDraft,
    useIdentityDraftScope,
    useIdentityFlyUp,
    useIdentitySeed,
} from "@/contexts/identity-draft-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccountBalance, useAccounts } from "@/data/accounts";
import { getAccountById, getLastUsedAccount } from "@/data/accounts-core";
import type { Account } from "@/data/accounts-core";
import { useGlobalCurrency } from "@/data/app-meta";
import { useLedgerZone } from "@/data/ledger-zone";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { formatFeeRate } from "@/domain/card-fee";
import { statementCycle } from "@/domain/card-statement";
import { formatTargetDate } from "@/domain/dates";
import { interestRateText, readInterestRate } from "@/domain/interest-rate";
import { impliedPaidCount, nextPreviewDue } from "@/domain/loan-display";
import { localDayKey, tomorrowLocal } from "@/domain/local-day";
import { formatAmount, minorUnitsFor, roundToMinorUnits } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { FREE_ACCOUNTS } from "@/domain/pro-limits";
import { useAccountIdentity } from "@/hooks/use-account-identity";
import { useLocaleTag } from "@/hooks/use-locale-tag";
import { useAccountSaveCapped, useCurrencyBlocked, useFreeAccountsUsed, useOpenPaywall } from "@/hooks/use-pro-gate";
import { useRegionCode } from "@/hooks/use-region-code";
import { useLanguage, useTranslation } from "@/i18n/context";
import { posthog } from "@/lib/posthog";
import { useHaptics } from "@/lib/use-haptics";
import { personDeleteNotice } from "@/screens/debts/debts-wording";
import { saveAccountCommand, setAccountArchivedCommand } from "@/state/accounts-commands";
import { runAtomCommand, SILENT } from "@/state/atom-command";
import { askForPaymentAlerts, rearmInstallmentReminders } from "@/state/surfaces-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { accountIdentityLookup, accountIdentitySeed, draftHasIdentity, logoMayReplaceIdentity } from "./identity-seed";
import type { KindSwitchFields, LoanFields } from "./loan-field-types";
import { readLoanTerm } from "./loan-term";
import { useLoanTermPrompt } from "./loan-term-prompt";
import { useYieldRatePrompt } from "./yield-rate-prompt";

export type AccountEditorProps =
    | { mode: "create"; initialName?: string; liability?: boolean }
    | { mode: "edit"; id: string };

export interface CardFields {
    dayLabel: (day: number) => string;
    limitLabel: string;
    limitValue: string | null;
    notSetLabel: string;
    onLimitPress: () => void;
    onPaymentDayChange: (day: number | null) => void;
    onStatementDayChange: (day: number | null) => void;
    paymentDay: number | null;
    paymentDayLabel: string;
    statementDay: number | null;
    statementDayLabel: string;
    /** The real due date of the last statement; null until both days are set. */
    statementDue: StatementDueFields | null;
}

export interface StatementDueFields {
    clearLabel: string;
    date: Date;
    label: string;
    /** Whether `date` differs from the monthly payment day. */
    moved: boolean;
    onChange: (date: Date) => void;
    onClear: () => void;
    range: { end: Date; start: Date };
}

export interface AccountFields {
    balanceEditA11y: string;
    balanceLabel: string;
    balanceSignA11y: string;
    /** Already formatted for the active language and currency, without its sign. */
    balanceValue: string;
    card: CardFields | null;
    currencyCode: string;
    currencyLabel: string;
    kindLabel: string;
    kindSwitch: KindSwitchFields | null;
    liability: boolean;
    loan: LoanFields | null;
    nameLabel: string;
    namePlaceholder: string;
    negative: boolean;
    onBalancePress: () => void;
    onCurrencyPress: () => void;
    onNameChange: (name: string) => void;
    onSubmitName: () => void;
    /** Omitted for a person, which hides the row. */
    onToggleLiability?: (next: boolean) => void;
    onToggleSign: () => void;
    /** Only an asset carries a fixed yield; a liability and a person hide the rows. */
    yieldFields: YieldFields | null;
}

export interface YieldFields {
    interestLabel: string;
    interestValue: string | null;
    maturityDate: Date | null;
    maturityLabel: string;
    notSetLabel: string;
    onInterestPress: () => void;
    onMaturityChange: (date: Date) => void;
    onMaturityClear: () => void;
}

export type { KindSwitchFields, LoanFields } from "./loan-field-types";

type IdentitySource = "initial" | "suggested" | "user";

type LoanAmountTarget = "balance" | "payment" | "principal";

function formKind(person: boolean, liability: boolean): AccountKind {
    if (person) {
        return "person";
    }
    return liability ? "liability" : "asset";
}

// oxlint-disable-next-line complexity -- coordinates the card, asset and two-step loan forms in one state tree.
export function useAccountForm(props: AccountEditorProps) {
    const { mode } = props;
    const db = useDatabase();
    const registry = use(RegistryContext);
    const editId = props.mode === "edit" ? props.id : null;
    const router = useRouter();
    const openPaywall = useOpenPaywall();
    const currencyBlocked = useCurrencyBlocked(editId);
    const accountCapped = useAccountSaveCapped();
    const freeUsed = useFreeAccountsUsed();
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const haptics = useHaptics();
    const globalCurrency = useGlobalCurrency(db);
    const settings = useAppSettings().state;
    const locale = useLocaleTag();
    const regionCode = useRegionCode();
    const { requestDelete } = useDeferredDelete("account");
    const zone = useLedgerZone(db);
    const calendar = zonedCalendar(zone);
    const allAccounts = useAccounts(db);

    useIdentityDraftScope();
    const { draft, setDraft } = useIdentityDraft();
    const { pickerOpen, setPickerOpen, floatProgress } = useIdentityFlyUp();

    // Lazy `useState`, not `useMemo`: a re-read would re-fire the draft effects below and clobber a picked logo.
    const [loaded] = useState<Account | null>(() =>
        mode === "edit" && editId != null ? getAccountById(db, editId) : null
    );

    const [failure, setFailure] = useState<string | null>(null);
    const [kindMode, setKindMode] = useState<"card" | "loan">(() =>
        loaded !== null && loaded.loanTermMonths !== null ? "loan" : "card"
    );
    const loanActive =
        mode === "edit"
            ? loaded !== null && loaded.loanTermMonths !== null
            : props.liability === true && kindMode === "loan";
    const [loanStep, setLoanStep] = useState<1 | 2>(1);
    const [loanAmountTarget, setLoanAmountTarget] = useState<LoanAmountTarget | null>(null);

    const currencySheetRef = useRef<BottomSheetModal>(null);
    const balanceSheetRef = useRef<BottomSheetModal>(null);
    const limitSheetRef = useRef<BottomSheetModal>(null);
    const loanAmountSheetRef = useRef<BottomSheetModal>(null);
    const loanFromPickerRef = useRef<BottomSheetModal>(null);
    // A saved loan's payment is explicit; only a create flow recomputes it until the user overrides it.
    const loanPaymentManual = useRef(mode === "edit" && loaded?.loanTermMonths != null);
    const loanBalanceManual = useRef(mode === "edit");

    const startingCurrency = loaded?.currency ?? globalCurrency;
    const [balanceAt] = useState(Date.now);
    const currentBalance = useAccountBalance(
        db,
        {
            currency: startingCurrency,
            id: loaded?.id ?? "",
            initialBalance: loaded?.initialBalance ?? 0,
        },
        balanceAt
    ).total;
    const person = loaded != null && isPerson(loaded);
    const activeAssets = allAccounts.filter(
        (account) =>
            account.archivedAt === null && account.deletedAt === null && toAccountKind(account.kind) === "asset"
    );
    const startingAssets = activeAssets.filter((account) => account.currency === startingCurrency);
    const loadedLoanFromValid =
        loaded?.loanFromAccountId != null && startingAssets.some((account) => account.id === loaded.loanFromAccountId)
            ? loaded.loanFromAccountId
            : null;
    const lastUsedAccount = getLastUsedAccount(db);
    let defaultLoanFromId = loadedLoanFromValid;
    if (loaded == null) {
        defaultLoanFromId =
            lastUsedAccount !== null && startingAssets.some((account) => account.id === lastUsedAccount.id)
                ? lastUsedAccount.id
                : (startingAssets[0]?.id ?? null);
    }
    const statementOf = (days: Pick<Account, "paymentDay" | "statementDay" | "statementDue">) => {
        if (days.paymentDay === null || days.statementDay === null) {
            return null;
        }
        const cycle = statementCycle(
            { paymentDay: days.paymentDay, statementDay: days.statementDay, statementDue: days.statementDue },
            balanceAt,
            zone
        );
        return { ...cycle, moved: cycle.dueOn.getTime() !== cycle.scheduledDueOn.getTime() };
    };
    const [initialValues] = useState(() => {
        const startingBalance = roundToMinorUnits(currentBalance, startingCurrency);
        const newLiability = props.mode === "create" && props.liability === true;
        return {
            balanceText: numberToNumpad(Math.abs(startingBalance), minorUnitsFor(startingCurrency)),
            currency: startingCurrency,
            interestText: loaded?.interestRate == null ? "" : interestRateText(loaded.interestRate, language),
            liability: toAccountKind(loaded?.kind) === "liability" || newLiability,
            limitText:
                loaded?.creditLimit == null ? "" : numberToNumpad(loaded.creditLimit, minorUnitsFor(startingCurrency)),
            loanAutopay: loaded?.loanAutopay ?? false,
            loanFirstDue: loaded?.loanFirstDue ?? loaded?.initialBalanceDate ?? new Date(balanceAt),
            loanFromAccountId: defaultLoanFromId,
            loanLender: loaded?.loanLender ?? "",
            loanPaymentText:
                loaded?.loanPayment == null ? "" : numberToNumpad(loaded.loanPayment, minorUnitsFor(startingCurrency)),
            loanPrincipalText:
                loaded?.loanPrincipal == null
                    ? ""
                    : numberToNumpad(loaded.loanPrincipal, minorUnitsFor(startingCurrency)),
            loanTermText: loaded === null || loaded.loanTermMonths === null ? "12" : String(loaded.loanTermMonths),
            maturityDate: loaded?.maturityDate ?? null,
            name: loaded?.name ?? (props.mode === "create" ? (props.initialName ?? "") : ""),
            negative: startingBalance < 0 || newLiability,
            paymentDay: loaded?.paymentDay ?? null,
            statementDay: loaded?.statementDay ?? null,
            statementDue: loaded?.statementDue ?? null,
        };
    });
    const form = useForm({
        defaultValues: initialValues,
        // oxlint-disable-next-line complexity -- loan fields add another branch to the existing validation and save.
        onSubmit: ({ value }) => {
            setFailure(null);
            // A currency swapped after typing can leave more precision than the new code has: JPY cannot hold "12.34".
            const magnitude = roundToMinorUnits(numpadToNumber(value.balanceText), value.currency);
            const balance = value.negative ? -magnitude : magnitude;
            const balanceChanged =
                value.balanceText !== initialValues.balanceText ||
                value.negative !== initialValues.negative ||
                value.currency !== initialValues.currency;
            const limit = roundToMinorUnits(numpadToNumber(value.limitText), value.currency);
            const card = value.liability && !person;
            const rate = readInterestRate(value.interestText);
            if (rate === undefined) {
                setFailure(t("debts.interest.invalid"));
                return;
            }
            const loanPrincipal = roundToMinorUnits(numpadToNumber(value.loanPrincipalText), value.currency);
            const loanPayment = roundToMinorUnits(numpadToNumber(value.loanPaymentText), value.currency);
            const loanTerm = readLoanTerm(value.loanTermText);
            if (
                loanActive &&
                (loanPrincipal <= 0 || loanPayment <= 0 || loanTerm == null || value.paymentDay == null)
            ) {
                setFailure(t(loanTerm === undefined ? "loans.field.termInvalid" : "accounts.error.saveFailed"));
                return;
            }
            const validFrom =
                value.loanFromAccountId != null &&
                activeAssets.some(
                    (account) => account.id === value.loanFromAccountId && account.currency === value.currency
                )
                    ? value.loanFromAccountId
                    : null;
            const input = loanActive
                ? {
                      creditLimit: null,
                      currency: value.currency,
                      customColor: draft.color ?? null,
                      emoji: draft.emoji ?? null,
                      icon: draft.icon ?? null,
                      imageColor: draft.photoColor ?? null,
                      imageUri: draft.photoUri ?? null,
                      interestRate: rate,
                      kind: "liability" as const,
                      loanAutopay: value.loanAutopay,
                      loanFirstDue: value.loanFirstDue,
                      loanFromAccountId: validFrom,
                      loanLender: value.loanLender.trim() === "" ? null : value.loanLender.trim(),
                      loanPayment,
                      loanPrincipal,
                      loanTermMonths: loanTerm ?? 0,
                      maturityDate: null,
                      name: value.name.trim(),
                      paymentDay: value.paymentDay,
                      statementDay: null,
                      statementDue: null,
                  }
                : {
                      creditLimit: card && limit > 0 ? limit : null,
                      currency: value.currency,
                      customColor: draft.color ?? null,
                      emoji: draft.emoji ?? null,
                      icon: draft.icon ?? null,
                      imageColor: draft.photoColor ?? null,
                      imageUri: draft.photoUri ?? null,
                      interestRate: rate,
                      kind: formKind(person, value.liability),
                      maturityDate: value.maturityDate,
                      name: value.name.trim(),
                      paymentDay: card ? value.paymentDay : null,
                      statementDay: card ? value.statementDay : null,
                      statementDue: card && statementOf(value)?.moved ? value.statementDue : null,
                  };
            if (mode === "edit" && loaded == null) {
                return;
            }
            const capped = accountCapped(input, mode === "create" ? null : loaded);
            // The form opens on the global currency, which is not capped, so an untouched field can still be the
            // second currency in the ledger.
            if (capped !== null || currencyBlocked(input)) {
                openPaywall(capped ?? "currencies");
                return;
            }
            return holdAfterSuccess(
                runAtomCommand(
                    registry,
                    saveAccountCommand,
                    {
                        balance,
                        db,
                        draft: input,
                        onFailure: (error) => {
                            console.error("Failed to save the account", error);
                            haptics("error");
                            setFailure(t("accounts.error.saveFailed"));
                        },
                        onSaved: (savedId) => {
                            if (isPerson(input)) {
                                if (mode === "create") {
                                    posthog?.capture("person_saved", { created: true });
                                }
                            } else {
                                posthog?.capture("account_saved", { account_kind: input.kind, mode });
                            }
                            haptics("success");
                            if (mode === "create" && loanActive) {
                                router.replace({
                                    params: { accountId: savedId },
                                    pathname: "/accounts/[accountId]",
                                });
                            } else {
                                router.back();
                            }
                            if (input.paymentDay !== null && input.statementDay !== null) {
                                askForPaymentAlerts(db);
                            }
                            rearmInstallmentReminders(db);
                        },
                        target:
                            loaded == null
                                ? { mode: "create" }
                                : {
                                      id: loaded.id,
                                      initialBalance: loaded.initialBalance,
                                      mode: "edit",
                                      reopenAt: balanceChanged ? new Date(balanceAt) : null,
                                  },
                    },
                    SILENT
                )
            );
        },
    });
    const {
        name,
        currency,
        balanceText,
        negative,
        liability,
        limitText,
        paymentDay,
        statementDay,
        statementDue,
        interestText,
        maturityDate,
        loanAutopay,
        loanFirstDue,
        loanFromAccountId,
        loanLender,
        loanPaymentText,
        loanPrincipalText,
        loanTermText,
    } = useSelector(form.store, (s) => s.values);
    const isSubmitting = useSelector(form.store, (s) => s.isSubmitting);

    // The Pro screen's "Use one of my currencies" comes back with this. A form still on a new currency needs a pick.
    const { pickCurrency } = useLocalSearchParams<{ pickCurrency?: string }>();
    useFocusEffect(() => {
        if (pickCurrency === undefined) {
            return;
        }
        router.setParams({ pickCurrency: undefined });
        const { currency: code, liability: owed, name: typed } = form.state.values;
        if (currencyBlocked({ currency: code, kind: formKind(person, owed), name: typed })) {
            currencySheetRef.current?.present();
        }
    });
    const parsedRate = readInterestRate(interestText);
    const loanTerm = readLoanTerm(loanTermText);
    const loanPrincipal = roundToMinorUnits(numpadToNumber(loanPrincipalText), currency);
    const loanPayment = roundToMinorUnits(numpadToNumber(loanPaymentText), currency);
    const loanPayerAccounts = activeAssets.filter((account) => account.currency === currency);
    const loanFromAccount = loanPayerAccounts.find((account) => account.id === loanFromAccountId) ?? null;
    const loanTermsForDisplay: LoanTerms = {
        annualRate: parsedRate === undefined ? null : parsedRate,
        firstDue: loanFirstDue,
        payment: loanPayment,
        paymentDay: paymentDay ?? calendar.parts(loanFirstDue.getTime()).date,
        principal: loanPrincipal,
        termMonths: loanTerm ?? 0,
    };
    const statement = statementOf({ paymentDay, statementDay, statementDue });
    const loanCanContinue = name.trim() !== "" && paymentDay !== null;
    const loanCanSave =
        name.trim() !== "" &&
        loanPrincipal > 0 &&
        loanPayment > 0 &&
        loanTerm != null &&
        paymentDay !== null &&
        parsedRate !== undefined;

    const recomputeLoan = (
        patch: Partial<{
            balanceText: string;
            currency: string;
            firstDue: Date;
            interestText: string;
            loanPaymentText: string;
            loanPrincipalText: string;
            loanTermText: string;
            paymentDay: number;
        }> = {}
    ) => {
        const next = { ...form.state.values, ...patch };
        const code = next.currency;
        const units = minorUnitsFor(code);
        const rawRate = readInterestRate(next.interestText);
        const rate = rawRate === undefined ? null : rawRate;
        const principal = roundToMinorUnits(numpadToNumber(next.loanPrincipalText), code);
        const term = readLoanTerm(next.loanTermText);
        const day = next.paymentDay ?? calendar.parts(next.loanFirstDue.getTime()).date;
        let payment = roundToMinorUnits(numpadToNumber(next.loanPaymentText), code);
        if (!loanPaymentManual.current) {
            payment =
                principal > 0 && term != null && term > 0
                    ? roundToMinorUnits(paymentToFinish(principal, rate, term, units), code)
                    : 0;
            form.setFieldValue("loanPaymentText", payment > 0 ? numberToNumpad(payment, units) : "");
        }
        if (mode === "create" && !loanBalanceManual.current) {
            const terms: LoanTerms = {
                annualRate: rate,
                firstDue: next.loanFirstDue,
                payment,
                paymentDay: day,
                principal,
                termMonths: term ?? 0,
            };
            const after = impliedPaidCount(terms, new Date(balanceAt), calendar);
            const remaining = scheduledLoanBalance(terms, after, units);
            form.setFieldValue("balanceText", numberToNumpad(remaining, units));
        }
    };

    const clampedLoanFirstDue = (day: number) => {
        const parts = calendar.parts(form.state.values.loanFirstDue.getTime());
        const lastDay = calendar.parts(calendar.at(parts.year, parts.month + 1, 0).getTime()).date;
        return calendar.at(parts.year, parts.month, Math.min(day, lastDay));
    };

    const changeLoanPaymentDay = (day: number) => {
        const first = clampedLoanFirstDue(day);
        form.setFieldValue("paymentDay", day);
        form.setFieldValue("loanFirstDue", first);
        recomputeLoan({ firstDue: first, paymentDay: day });
    };

    const changeLoanFirstDue = (next: Date) => {
        const parts = calendar.parts(next.getTime());
        form.setFieldValue("loanFirstDue", next);
        form.setFieldValue("paymentDay", parts.date);
        recomputeLoan({ firstDue: next, paymentDay: parts.date });
    };

    const openLoanAmount = (target: LoanAmountTarget) => {
        Keyboard.dismiss();
        setLoanAmountTarget(target);
        loanAmountSheetRef.current?.present();
    };

    const [identitySource, setIdentitySource] = useState<IdentitySource>("initial");
    const hasIdentity = draftHasIdentity(draft);

    const [seed] = useState(() => accountIdentitySeed(mode, loaded));
    useIdentitySeed(seed);

    const identity = useAccountIdentity({
        ...accountIdentityLookup(mode, loaded, settings.get),
        canAttach: () => logoMayReplaceIdentity(identitySource, pickerOpen, hasIdentity),
        initialName: initialValues.name,
        locale,
        onClear: () => {
            if (identitySource !== "suggested") {
                return;
            }
            setIdentitySource("initial");
            setDraft((previous) => ({
                ...previous,
                photoColor: null,
                photoUri: null,
            }));
        },
        onLogo: (logo) => {
            setIdentitySource("suggested");
            setDraft((previous) => ({
                ...previous,
                photoColor: logo.imageColor,
                photoUri: logo.imageUri,
            }));
        },
        regionCode,
    });

    const submit = () => pressSubmit(form);

    const yieldRate = useYieldRatePrompt(interestText, (text) => {
        form.setFieldValue("interestText", text);
        if (loanActive) {
            recomputeLoan({ interestText: text });
        }
    });
    const loanTermPrompt = useLoanTermPrompt(loanTermText, (next) => {
        form.setFieldValue("loanTermText", next);
        recomputeLoan({ loanTermText: next });
    });

    const setKind = (next: "card" | "loan") => {
        setKindMode(next);
        setLoanStep(1);
        if (next === "loan" && form.state.values.paymentDay == null) {
            const day = calendar.parts(balanceAt).date;
            form.setFieldValue("paymentDay", day);
            form.setFieldValue("loanFirstDue", clampedLoanFirstDue(day));
        }
        if (next === "loan" && form.state.values.loanTermText === "") {
            form.setFieldValue("loanTermText", "12");
        }
    };

    const openPicker = () => {
        Keyboard.dismiss();
        // Opening the picker claims the tile, so a late suggestion cannot overwrite what the user is about to choose.
        setIdentitySource("user");
        setPickerOpen(true);
        router.push("/transactions/identity");
    };

    const submitName = () => {
        if (loanActive && loanStep === 1) {
            if (loanCanContinue) {
                Keyboard.dismiss();
                setLoanStep(2);
            }
            return;
        }
        submit();
    };

    const loanTermValid = loanTerm != null;
    const loanFields: LoanFields | null = loanActive
        ? {
              annualInterestLabel: t("loans.field.annualInterest"),
              autopay: loanAutopay,
              autopayFootnote: t("loans.field.autopayFootnote"),
              autopayLabel: t("loans.field.autopay"),
              backLabel: t("common.back"),
              balanceDisplay: formatAmount(numpadToNumber(balanceText), currency, true, language),
              balanceLeftLabel: t("loans.field.balanceLeft"),
              changeAmountLabel: t("loans.action.changeAmount"),
              currencyCode: currency,
              dayLabel: (day) => t("accounts.field.day", { day }),
              firstDue: loanFirstDue,
              firstPaymentLabel: t("loans.field.firstPayment"),
              firstPaymentValue: formatTargetDate(loanDueDate(loanTermsForDisplay, 1, calendar), language, zone),
              frequencyLabel: t("loans.field.frequency"),
              frequencyValue: t("loans.frequency.everyMonth", {
                  day: loanTermsForDisplay.paymentDay,
              }),
              interestDisplay: parsedRate == null ? t("accounts.field.notSet") : formatFeeRate(parsedRate, language),
              interestInvalid: parsedRate === undefined,
              interestText,
              lastPaymentLabel: t("loans.field.lastPayment"),
              lastPaymentValue:
                  loanTerm == null
                      ? t("accounts.field.notSet")
                      : formatTargetDate(loanDueDate(loanTermsForDisplay, loanTerm, calendar), language, zone),
              lender: loanLender,
              lenderLabel: t("loans.field.lender"),
              monthlyPaymentLabel: t("loans.field.monthlyPayment"),
              name,
              nameLabel: t("accounts.field.name"),
              namePlaceholder: t("accounts.namePlaceholder"),
              nextPaymentDetail:
                  loanAutopay && loanFromAccount !== null
                      ? t("loans.header.autopay", { account: loanFromAccount.name })
                      : null,
              nextPaymentLabel: t("loans.field.nextPayment"),
              nextPaymentValue: formatTargetDate(
                  nextPreviewDue(loanTermsForDisplay, calendar, balanceAt),
                  language,
                  zone
              ),
              onAutopayChange: (value) => form.setFieldValue("loanAutopay", value),
              onBack: () => setLoanStep(1),
              onBalancePress: () => openLoanAmount("balance"),
              onCurrencyPress: () => {
                  Keyboard.dismiss();
                  currencySheetRef.current?.present();
              },
              onFirstDueChange: changeLoanFirstDue,
              onInterestChange: (value) => {
                  form.setFieldValue("interestText", value);
                  recomputeLoan({ interestText: value });
              },
              onInterestPress: yieldRate.open,
              onLenderChange: (value) => form.setFieldValue("loanLender", value),
              onNameChange: (next) => {
                  form.setFieldValue("name", next);
                  identity.onNameChange(next);
              },
              onPaidFromPress: () => {
                  Keyboard.dismiss();
                  loanFromPickerRef.current?.present();
              },
              onPaymentDayChange: changeLoanPaymentDay,
              onPaymentPress: () => openLoanAmount("payment"),
              onPrincipalPress: () => openLoanAmount("principal"),
              onSubmitName: submitName,
              onTermChange: (value) => {
                  form.setFieldValue("loanTermText", value);
                  recomputeLoan({ loanTermText: value });
              },
              onTermPress: loanTermPrompt.open,
              originalAmountLabel: t("loans.field.originalAmount"),
              paidFromLabel: t("loans.field.paidFrom"),
              paidFromValue: loanFromAccount?.name ?? t("accounts.field.notSet"),
              paymentAmount: loanPayment,
              paymentDay: paymentDay ?? loanTermsForDisplay.paymentDay,
              paymentDayLabel: t("loans.field.paymentDay"),
              paymentDisplay: formatAmount(loanPayment, currency, true, language),
              principalDisplay:
                  loanPrincipal > 0
                      ? formatAmount(loanPrincipal, currency, true, language)
                      : t("accounts.field.notSet"),
              scheduleTitle: t("loans.section.schedule"),
              step: loanStep,
              termInvalid: !loanTermValid,
              termLabel: t("loans.field.termLabel"),
              termText: loanTermText,
              termValue:
                  loanTerm == null ? t("accounts.field.notSet") : t("loans.field.termMonths", { count: loanTerm }),
              termsTitle: t("loans.section.terms"),
          }
        : null;

    const kindSwitch: KindSwitchFields | null =
        mode === "create" && props.liability === true
            ? {
                  onChange: setKind,
                  options: [
                      { label: t("loans.segment.card"), value: "card" },
                      { label: t("loans.segment.loan"), value: "loan" },
                  ],
                  value: kindMode,
              }
            : null;

    let primaryLabel = mode === "create" ? t("accounts.addAccount") : t("accounts.saveAccount");
    if (loanActive) {
        if (loanStep === 1) {
            primaryLabel = t("common.continue");
        } else {
            primaryLabel = mode === "create" ? t("loans.action.create") : t("common.save");
        }
    }
    const title =
        props.mode === "create"
            ? t(props.liability === true ? "accounts.nav.newLiability" : "accounts.nav.new")
            : t(loaded?.loanTermMonths == null ? "accounts.nav.edit" : "loans.action.edit");
    const primaryPress =
        loanActive && loanStep === 1
            ? () => {
                  if (loanCanContinue) {
                      Keyboard.dismiss();
                      setLoanStep(2);
                  }
              }
            : submit;

    const fields: AccountFields = {
        balanceEditA11y: t("accounts.a11y.editBalance"),
        balanceLabel: t("accounts.field.balance"),
        balanceSignA11y: t("accounts.a11y.balanceSign"),
        balanceValue: formatAmount(numpadToNumber(balanceText), currency, true, language),
        card:
            liability && !person && !loanActive
                ? {
                      dayLabel: (day) => t("accounts.field.day", { day }),
                      limitLabel: t("accounts.field.creditLimit"),
                      limitValue:
                          numpadToNumber(limitText) > 0
                              ? formatAmount(numpadToNumber(limitText), currency, true, language)
                              : null,
                      notSetLabel: t("accounts.field.notSet"),
                      onLimitPress: () => {
                          Keyboard.dismiss();
                          limitSheetRef.current?.present();
                      },
                      onPaymentDayChange: (day) => form.setFieldValue("paymentDay", day),
                      onStatementDayChange: (day) => form.setFieldValue("statementDay", day),
                      paymentDay,
                      paymentDayLabel: t("accounts.field.paymentDay"),
                      statementDay,
                      statementDayLabel: t("accounts.field.statementDay"),
                      statementDue:
                          statement === null || mode === "create"
                              ? null
                              : {
                                    clearLabel: t("accounts.a11y.usePaymentDay"),
                                    date: statement.dueOn,
                                    label: t("accounts.field.thisStatementDue"),
                                    moved: statement.moved,
                                    onChange: (date) =>
                                        form.setFieldValue(
                                            "statementDue",
                                            movedDue(
                                                localDayKey(statement.closedOn.getTime(), zone),
                                                localDayKey(date.getTime(), zone)
                                            )
                                        ),
                                    onClear: () => form.setFieldValue("statementDue", null),
                                    range: {
                                        end: statement.latestDueOn,
                                        start: tomorrowLocal(statement.closedOn.getTime(), zone),
                                    },
                                },
                  }
                : null,
        currencyCode: currency,
        currencyLabel: t("accounts.field.currency"),
        kindLabel: t("accounts.field.kind"),
        kindSwitch,
        liability,
        loan: loanFields,
        nameLabel: t("accounts.field.name"),
        namePlaceholder: t("accounts.namePlaceholder"),
        negative,
        onBalancePress: () => {
            Keyboard.dismiss();
            balanceSheetRef.current?.present();
        },
        onCurrencyPress: () => {
            Keyboard.dismiss();
            currencySheetRef.current?.present();
        },
        onNameChange: (next) => {
            form.setFieldValue("name", next);
            identity.onNameChange(next);
        },
        onSubmitName: submitName,
        onToggleLiability:
            loaded == null || person
                ? undefined
                : (next) => {
                      form.setFieldValue("liability", next);
                      // A savings yield is not a debt's interest, so the terms never carry over a kind switch.
                      form.setFieldValue("interestText", "");
                      form.setFieldValue("maturityDate", null);
                  },
        onToggleSign: () => form.setFieldValue("negative", !negative),
        yieldFields:
            liability || person
                ? null
                : {
                      interestLabel: t("accounts.form.yearlyInterest"),
                      interestValue: parsedRate == null ? null : formatFeeRate(parsedRate, language),
                      maturityDate,
                      maturityLabel: t("accounts.form.matures"),
                      notSetLabel: t("accounts.field.notSet"),
                      onInterestPress: yieldRate.open,
                      onMaturityChange: (date) => form.setFieldValue("maturityDate", date),
                      onMaturityClear: () => form.setFieldValue("maturityDate", null),
                  },
    };

    // No confirmation: the write is held for the undo window by a toast mounted at the app root, outliving this sheet.
    const deleteAccount =
        loaded == null
            ? null
            : () => {
                  const held = requestDelete(
                      loaded.id,
                      person ? personDeleteNotice(t, loaded.name) : { body: t("accounts.undo.body") }
                  );
                  if (held) {
                      haptics("warning");
                      router.back();
                  }
              };

    const setArchived = useAtomAction(
        setAccountArchivedCommand,
        {
            onFailure: (cause) => {
                console.error("Failed to archive the account", Cause.squash(cause));
                haptics("error");
                setFailure(t("accounts.error.archiveFailed"));
            },
            onSuccess: () => {
                haptics("success");
                router.back();
            },
        },
        SILENT
    );
    const archiveAccount =
        loaded == null || person || loaded.archivedAt !== null
            ? null
            : () => {
                  Alert.alert(t("accounts.archive.title", { name: loaded.name }), t("accounts.archive.body"), [
                      { style: "cancel", text: t("common.cancel") },
                      {
                          onPress: () => setArchived({ archived: true, db, id: loaded.id }),
                          text: t("accounts.archive"),
                      },
                  ]);
              };

    const loanAmountText: Record<LoanAmountTarget, string> = {
        balance: balanceText,
        payment: loanPaymentText,
        principal: loanPrincipalText,
    };
    const loanAmountValue = loanAmountTarget === null ? "" : loanAmountText[loanAmountTarget];

    const loanReady = loanStep === 1 ? loanCanContinue : loanCanSave;
    const canSave = (loanActive ? loanReady : name.trim() !== "") && !isSubmitting;

    return {
        archiveAccount,
        balanceSheet: {
            code: currency,
            minorUnits: minorUnitsFor(currency),
            onChange: (next: string) => form.setFieldValue("balanceText", next),
            onDone: () => balanceSheetRef.current?.dismiss(),
            ref: balanceSheetRef,
            value: balanceText,
        },
        canSave,
        limitSheet: {
            code: currency,
            minorUnits: minorUnitsFor(currency),
            onChange: (next: string) => form.setFieldValue("limitText", next),
            onDone: () => limitSheetRef.current?.dismiss(),
            ref: limitSheetRef,
            value: limitText,
        },
        loanAmountSheet: {
            code: currency,
            minorUnits: minorUnitsFor(currency),
            onChange: (next: string) => {
                if (loanAmountTarget === "payment") {
                    loanPaymentManual.current = true;
                    form.setFieldValue("loanPaymentText", next);
                } else if (loanAmountTarget === "principal") {
                    form.setFieldValue("loanPrincipalText", next);
                    recomputeLoan({ loanPrincipalText: next });
                } else if (loanAmountTarget === "balance") {
                    loanBalanceManual.current = true;
                    form.setFieldValue("balanceText", next);
                }
            },
            onDone: () => {
                loanAmountSheetRef.current?.dismiss();
                setLoanAmountTarget(null);
            },
            ref: loanAmountSheetRef,
            value: loanAmountValue,
        },
        loanPicker: {
            accounts: loanPayerAccounts,
            allowNone: true,
            db,
            onCreate: () => {
                Keyboard.dismiss();
                router.push("/accounts/create");
            },
            onSelect: (account: Account | null) => {
                form.setFieldValue("loanFromAccountId", account?.id ?? null);
            },
            ref: loanFromPickerRef,
            selectedId: loanFromAccount?.id ?? null,
        },
        currencySheet: {
            onSelect: (code: string) => {
                currencySheetRef.current?.dismiss();
                if (currencyBlocked({ currency: code, kind: formKind(person, liability), name })) {
                    openPaywall("currencies");
                    return;
                }
                form.setFieldValue("currency", code);
                if (loanActive) {
                    const assets = activeAssets.filter((account) => account.currency === code);
                    const currentId = form.state.values.loanFromAccountId;
                    const nextFrom =
                        assets.find((account) => account.id === currentId)?.id ??
                        (lastUsedAccount === null
                            ? undefined
                            : assets.find((account) => account.id === lastUsedAccount.id)?.id) ??
                        assets[0]?.id ??
                        null;
                    form.setFieldValue("loanFromAccountId", nextFrom);
                    recomputeLoan({ currency: code });
                }
            },
            ref: currencySheetRef,
            selected: currency,
        },
        deleteAccount,
        draft,
        failure,
        fields,
        floatProgress,
        isSubmitting,
        lastFree:
            mode === "create" &&
            freeUsed === FREE_ACCOUNTS - 1 &&
            !isInstallmentAppAccount({ kind: formKind(person, liability), name }) &&
            !currencyBlocked({ currency, kind: formKind(person, liability), name }),
        name,
        openPicker,
        person,
        pickerOpen,
        primaryLabel,
        primaryPress,
        resetIdentity: () => {
            setIdentitySource("user");
            setDraft({
                color: draft.color,
                emoji: null,
                icon: null,
                photoColor: null,
                photoUri: null,
            });
        },
        tint: draft.photoColor ?? draft.color ?? colors.foreground,
        title,
        yieldRateDialog: yieldRate.dialog,
    };
}
