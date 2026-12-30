import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { RecurringType } from "@outlayr/money/recurrence";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { CategoryPickerSheet } from "@/components/category-picker-sheet";
import type { CategoryPickerSheetRef } from "@/components/category-picker-sheet";
import { CustomScheduleSheet } from "@/components/custom-schedule-sheet";
import { OriBrandSheet } from "@/components/ori/ori-brand-sheet";
import { OriEntryFields, OriTransferFields } from "@/components/ori/ori-card";
import type { OriWholeReply } from "@/components/ori/ori-chat-props";
import { OriDateSheet } from "@/components/ori/ori-date-sheet";
import { OriTextSheet } from "@/components/ori/ori-text-sheet";
import type { OriTextTarget } from "@/components/ori/ori-text-sheet";
import { NewAccountSheet } from "@/components/voice/new-account-sheet";
import { getAccountById } from "@/data/accounts-core";
import type { Account } from "@/data/accounts-core";
import { getCategoryById } from "@/data/categories-core";
import type { Category } from "@/data/categories-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { pendingCategoryFor } from "@/domain/category-presets";
import { minorUnitsFor } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import { addsAccount, wornDomain } from "@/domain/ori-plan";
import type { Filing } from "@/domain/ori-plan";
import { paywallHref } from "@/domain/paywall-trigger";
import { localIsoDate, suggestAccounts } from "@/domain/voice-entry";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import type { VoiceEntryCorrections, VoiceTransferCorrections } from "@/domain/voice-review";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";

import type { OriChatHook } from "./use-ori-chat";
import { useVoiceAccount } from "./use-voice-account";

type Question = Extract<OriWholeReply, { kind: "asked" }>;

const CHOICES = 2;

const dateAt = (ms: number) => new Date(ms);

function recurringTypeOf(value: number): RecurringType {
    if (
        value === RECURRING_TYPE.daily ||
        value === RECURRING_TYPE.weekly ||
        value === RECURRING_TYPE.monthly ||
        value === RECURRING_TYPE.yearly
    ) {
        return value;
    }
    return RECURRING_TYPE.monthly;
}

/** The first ones whose name no other shares, so a tap can only mean one. */
function toldApart(candidates: readonly { id: string; name: string | null }[]) {
    const names = new Map<string, number>();
    for (const { name } of candidates) {
        const key = name?.trim().toLowerCase();
        if (key) {
            names.set(key, (names.get(key) ?? 0) + 1);
        }
    }
    return candidates
        .flatMap(({ id, name }) => (name && names.get(name.trim().toLowerCase()) === 1 ? [{ id, name }] : []))
        .slice(0, CHOICES);
}

/** The rows of a single entry or transfer, the sheets that edit it, and the ones a row of several opens. */
// oxlint-disable-next-line complexity -- one hook holds the sheets of a change; each edits a field of the same draft.
export function useOriSheets(
    db: Database,
    {
        chat: { draft, recorder },
        saving,
        saveEntry,
    }: {
        chat: Pick<OriChatHook, "draft" | "recorder">;
        saveEntry: (entry: ResolvedVoiceEntry) => void;
        saving: boolean;
    }
) {
    const router = useRouter();
    const t = useTranslation();
    const zone = useLedgerZone(db);
    const nowMs = useNow();
    const createAccount = useCreateAccount();
    const { accounts, context, currency, live } = recorder;
    const { single } = draft;
    const resolved = single?.draft ?? null;
    const entry = resolved?.kind === "entry" ? resolved : null;
    const transfer = resolved?.kind === "transfer" ? resolved : null;

    const entryAccountRef = useRef<BottomSheetModal>(null);
    const newAccountRef = useRef<BottomSheetModal>(null);
    const transferAccountRef = useRef<BottomSheetModal>(null);
    const categoryRef = useRef<CategoryPickerSheetRef>(null);
    const amountRef = useRef<BottomSheetModal>(null);
    const textRef = useRef<BottomSheetModal>(null);
    const brandRef = useRef<BottomSheetModal>(null);
    const [amountText, setAmountText] = useState("");
    const [dateOpen, setDateOpen] = useState(false);
    const [scheduleOpen, setScheduleOpen] = useState(false);
    const [textTarget, setTextTarget] = useState<{ field: "details" | "merchant"; target: OriTextTarget } | null>(null);
    /** The row of several the category picker is open for. Null picks for the single one. */
    const [unfiled, setUnfiled] = useState<ResolvedVoiceEntry | null>(null);
    const [brandKey, setBrandKey] = useState<string | null>(null);
    const [transferLeg, setTransferLeg] = useState<"from" | "to" | null>(null);

    useMirror([textTarget], () => {
        if (textTarget !== null) {
            textRef.current?.present();
        }
    });

    // What is being saved is what was read when the button was tapped.
    const editEntry = (patch: VoiceEntryCorrections) => {
        if (single !== null && !saving) {
            draft.editEntry(single.key, patch);
        }
    };
    const editTransfer = (patch: VoiceTransferCorrections) => {
        if (single !== null && !saving) {
            draft.editTransfer(single.key, patch);
        }
    };
    const pickEntryAccount = (accountId: string) => {
        const picked = entry?.accountId === accountId && entry.spokenAccount === null && !entry.accountUnresolved;
        if (!picked) {
            editEntry({ accountId });
        }
    };

    const voiceAccount = useVoiceAccount({
        accountPickerRef: entryAccountRef,
        currency,
        db,
        entry,
        live,
        newAccountRef,
        onPaywall: (trigger) => router.push(paywallHref(trigger)),
        onPick: pickEntryAccount,
        onSave: saveEntry,
        request: single?.changeId ?? null,
    });

    const openAmount = () => {
        if (resolved !== null) {
            setAmountText(numberToNumpad(resolved.amount, minorUnitsFor(resolved.currency)));
            amountRef.current?.present();
        }
    };
    const changeAmount = (text: string) => {
        setAmountText(text);
        const amount = numpadToNumber(text);
        if (resolved === null || resolved.amount === amount) {
            return;
        }
        if (resolved.kind === "entry") {
            editEntry({ amount });
        } else {
            editTransfer({ amount });
        }
    };

    const changeDate = (date: Date) => {
        if (resolved === null || localIsoDate(date, zone) === localIsoDate(resolved.date, zone)) {
            return;
        }
        if (resolved.kind === "entry") {
            editEntry({ date });
        } else {
            editTransfer({ date });
        }
    };

    const file = (category: Filing) => {
        categoryRef.current?.dismiss();
        if (saving) {
            return;
        }
        if (unfiled === null) {
            editEntry({ category });
        } else {
            draft.fileLike(unfiled, category);
        }
    };
    const pickCategory = ({ id }: Category) => {
        const picked =
            unfiled === null && entry?.categoryId === id && entry.pendingCategory === null && !entry.categoryUnresolved;
        if (picked) {
            categoryRef.current?.dismiss();
        } else {
            file({ categoryId: id, pendingCategory: null });
        }
    };
    const openCategory = (of: ResolvedVoiceEntry | null) => {
        setUnfiled(of);
        categoryRef.current?.present();
    };

    const openMerchant = () => {
        if (entry !== null) {
            setTextTarget({
                field: "merchant",
                target: {
                    maxLength: 80,
                    placeholder: t("transaction.sentence.blank.merchant"),
                    title: t("transaction.field.merchant"),
                    value: entry.merchant,
                },
            });
        }
    };
    const openDetails = () => {
        if (resolved !== null) {
            setTextTarget({
                field: "details",
                target: {
                    maxLength: 200,
                    multiline: true,
                    placeholder: t("transaction.field.notesPlaceholder"),
                    title: resolved.kind === "entry" ? t("transaction.field.notes") : t("transfers.field.note"),
                    value: resolved.details ?? "",
                },
            });
        }
    };
    const applyText = (value: string) => {
        const text = value.trim();
        if (textTarget?.field === "merchant") {
            if (entry !== null && text !== entry.merchant) {
                editEntry({ merchant: text });
            }
            return;
        }
        const details = text === "" ? null : text;
        if (textTarget === null || resolved === null || details === resolved.details) {
            return;
        }
        if (resolved.kind === "entry") {
            editEntry({ details });
        } else {
            editTransfer({ details });
        }
    };

    const openLeg = (leg: "from" | "to") => {
        setTransferLeg(leg);
        transferAccountRef.current?.present();
    };
    const pickLeg = (account: Account | null) => {
        transferAccountRef.current?.dismiss();
        if (account !== null && transferLeg !== null) {
            const candidate = { currency: account.currency, id: account.id, name: account.name };
            editTransfer(transferLeg === "from" ? { fromAccount: candidate } : { toAccount: candidate });
        }
    };

    const choosing = draft.rows
        .map(({ row }) => row)
        .filter(addsAccount)
        .find(({ key }) => key === brandKey);

    const accountName = (id: string) =>
        accounts.find((candidate) => candidate.id === id)?.name ?? getAccountById(db, id)?.name ?? null;

    /** What it lacks, when one tap can settle it. */
    const questionOf = (asked: ResolvedVoiceEntry): Question | null => {
        const account = asked.accountId === null || asked.accountUnresolved;
        const category = (asked.categoryId === null && asked.pendingCategory === null) || asked.categoryUnresolved;
        if (!account && !category) {
            return null;
        }
        const choices = toldApart(
            account ? accounts : context.categories.filter(({ income }) => income === asked.income)
        ).map(({ id, name }) => ({
            label: name,
            onPress: () =>
                account ? pickEntryAccount(id) : editEntry({ category: { categoryId: id, pendingCategory: null } }),
        }));
        const accountPrompt = asked.income ? "voice.ask.account" : "voice.ask.payment";
        return choices.length === 0
            ? null
            : { choices, kind: "asked", prompt: t(account ? accountPrompt : "voice.ask.category") };
    };

    const fieldsOf = () => {
        if (single === null) {
            return null;
        }
        const { suggested } = single;
        if (single.draft.kind === "transfer") {
            return (
                <OriTransferFields
                    accountName={accountName}
                    draft={single.draft}
                    fromName={single.said?.fromAccountName ?? null}
                    onDate={() => setDateOpen(true)}
                    onDetails={openDetails}
                    onFrom={() => openLeg("from")}
                    onTo={() => openLeg("to")}
                    showDateSuggested={suggested.date}
                    showFromSuggested={suggested.from}
                    showToSuggested={suggested.to}
                    toName={single.said?.toAccountName ?? null}
                    zone={zone}
                />
            );
        }
        return (
            <OriEntryFields
                accountName={accountName}
                asksAccount={accounts.length > 0}
                categoryName={(id) => getCategoryById(db, id)?.name ?? null}
                draft={single.draft}
                onAccount={voiceAccount.openPicker}
                onCategory={() => openCategory(null)}
                onDate={() => setDateOpen(true)}
                onDetails={openDetails}
                onSchedule={() => setScheduleOpen(true)}
                showCategorySuggested={suggested.category}
                showDateSuggested={suggested.date}
                zone={zone}
            />
        );
    };

    const code = resolved?.currency ?? "USD";
    const legs = { from: transfer?.fromAccount, to: transfer?.toAccount };
    const sheets = (
        <>
            <AccountPickerSheet
                allowNone={false}
                createName={entry?.spokenAccount ?? null}
                db={db}
                onCreate={voiceAccount.startNewAccount}
                onDismiss={voiceAccount.afterPickerDismiss}
                onSelect={(account) => {
                    if (account !== null) {
                        pickEntryAccount(account.id);
                    }
                }}
                ref={entryAccountRef}
                selectedId={entry?.accountId ?? null}
                suggestedIds={suggestAccounts(accounts, entry?.spokenAccount ?? null).map(({ id }) => id)}
            />
            <NewAccountSheet
                currency={voiceAccount.sheetCurrency}
                entryName={entry?.spokenAccount ?? ""}
                onCreate={voiceAccount.submitNewAccount}
                ref={newAccountRef}
                saveEntry={voiceAccount.savesAfterCreate}
            />
            <AccountPickerSheet
                accounts={accounts}
                allowNone={false}
                db={db}
                onCreate={() => {
                    transferAccountRef.current?.dismiss();
                    createAccount();
                }}
                onSelect={pickLeg}
                ref={transferAccountRef}
                selectedId={(transferLeg === null ? null : legs[transferLeg]?.id) ?? null}
            />
            <CategoryPickerSheet
                db={db}
                income={(unfiled ?? entry)?.income ?? false}
                onCreate={(name) => file({ categoryId: null, pendingCategory: pendingCategoryFor(name, null) })}
                onSelect={pickCategory}
                ref={categoryRef}
                selectedId={unfiled === null ? (entry?.categoryId ?? null) : null}
            />
            <AmountEntrySheet
                code={code}
                minorUnits={minorUnitsFor(code)}
                onChange={changeAmount}
                onDone={() => amountRef.current?.dismiss()}
                ref={amountRef}
                value={amountText}
            />
            <OriDateSheet
                onChange={changeDate}
                onClose={() => setDateOpen(false)}
                open={dateOpen}
                value={resolved?.date ?? dateAt(nowMs)}
                zone={zone}
            />
            <OriTextSheet
                onDismiss={() => setTextTarget(null)}
                onDone={applyText}
                ref={textRef}
                target={textTarget?.target ?? null}
            />
            <OriBrandSheet
                current={choosing === undefined ? undefined : wornDomain(choosing)}
                onDismiss={() => setBrandKey(null)}
                onPick={(brand) => {
                    if (choosing !== undefined && !saving) {
                        draft.brandRow(choosing.key, brand);
                    }
                }}
                ref={brandRef}
            />
            <CustomScheduleSheet
                firstPayment={entry?.date ?? dateAt(nowMs)}
                onDone={(type, coefficient) => {
                    setScheduleOpen(false);
                    if (
                        entry !== null &&
                        (entry.recurrence?.type !== type || entry.recurrence.coefficient !== coefficient)
                    ) {
                        editEntry({ recurrence: { coefficient, type: recurringTypeOf(type) } });
                    }
                }}
                onOpenChange={(open) => {
                    if (!open) {
                        setScheduleOpen(false);
                    }
                }}
                open={scheduleOpen}
                recurringCoefficient={entry?.recurrence?.coefficient ?? 1}
                recurringType={entry?.recurrence?.type ?? RECURRING_TYPE.monthly}
            />
        </>
    );

    return {
        chooseCompany: (key: string) => {
            if (!saving) {
                setBrandKey(key);
                brandRef.current?.present();
            }
        },
        openAccounts: voiceAccount.openPicker,
        openCategory,
        question: entry === null || saving ? null : questionOf(entry),
        sheets,
        /** What a tap on its name and amount opens, and the rows under them. Null for anything but a single one. */
        single:
            resolved === null
                ? null
                : {
                      edit: { money: openAmount, name: entry === null ? null : openMerchant },
                      fields: fieldsOf(),
                      kind:
                          resolved.kind === "transfer"
                              ? t("transfers.title")
                              : t(resolved.income ? "common.income" : "common.expense"),
                  },
    };
}
