import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { serializeReceipt } from "@outlayr/money/receipt";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { RecurringType } from "@outlayr/money/recurrence";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import type { Href } from "expo-router";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { Alert, Keyboard, View } from "react-native";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { CategoryPickerSheet } from "@/components/category-picker-sheet";
import type { CategoryPickerSheetRef } from "@/components/category-picker-sheet";
import { CustomScheduleSheet } from "@/components/custom-schedule-sheet";
import { LimitToast } from "@/components/limit-toast";
import { OriAnswer } from "@/components/ori/ori-answer";
import { OriBrandSheet } from "@/components/ori/ori-brand-sheet";
import { OriDateSheet } from "@/components/ori/ori-date-sheet";
import type { OriInputHandle } from "@/components/ori/ori-dock";
import { OriSavedSlip } from "@/components/ori/ori-saved-slip";
import type { SavedNotice } from "@/components/ori/ori-saved-slip";
import { OriScreenView } from "@/components/ori/ori-screen-view";
import { OriTextSheet } from "@/components/ori/ori-text-sheet";
import type { OriTextTarget } from "@/components/ori/ori-text-sheet";
import { NewAccountSheet } from "@/components/voice/new-account-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { getAccountById } from "@/data/accounts-core";
import type { Account } from "@/data/accounts-core";
import { Meta } from "@/data/app-meta-core";
import { getCategoryById } from "@/data/categories-core";
import type { Category } from "@/data/categories-core";
import { UNDO_WINDOW_MS } from "@/data/deferred-delete-registry";
import { useLedgerZone } from "@/data/ledger-zone";
import { photoFileName } from "@/data/photo-store-core";
import { useNow } from "@/data/use-now";
import { useOriToday } from "@/data/use-ori-today";
import { pendingCategoryFor } from "@/domain/category-presets";
import { minorUnitsFor } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import type { Brand } from "@/domain/ori-brand";
import { clearHandedOffWords, handedOffWords, noticeAbout, openHref, oriWaits } from "@/domain/ori-open";
import type { OriAbout, OriParams } from "@/domain/ori-open";
import { addsAccount, chosenWrites, isSettingWrite, onlyQuestion, wornDomain } from "@/domain/ori-plan";
import type { PlanWrite } from "@/domain/ori-plan";
import { needsNotifications } from "@/domain/ori-setup";
import type { OriToday } from "@/domain/ori-today";
import { paywallHref } from "@/domain/paywall-trigger";
import {
    localIsoDate,
    savableEntry,
    savableTransfer,
    stillCurrent,
    suggestAccounts,
    transferStillCurrent,
} from "@/domain/voice-entry";
import type { ResolvedVoiceEntry, ResolvedVoiceTransfer } from "@/domain/voice-entry";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useProEntitled } from "@/hooks/use-pro-locked";
import { isLimitRefusal, useLimitNotice } from "@/hooks/use-usage-limits";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import type { TranslatableKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useMirror, useOnChange, useLayoutMirror, useTimers } from "@/lib/lifecycle";
import { showDeniedAlert } from "@/lib/notification-denied";
import { notifyUndoable } from "@/lib/notify";
import { useHaptics } from "@/lib/use-haptics";
import { useCommitLatch } from "@/screens/budgets/components/use-commit-latch";
import { handOff } from "@/screens/installments/use-screenshot-import";
import { fromCommand, openAppSettings, voidAppFlowCommand, voidFlowCommand } from "@/state/entry-commands";
import { entryHref } from "@/state/entry-params";
import { logged } from "@/state/entry-save";
import { OriGoalUnvalued } from "@/state/ori-money";
import { dressNewAccounts, fetchPlanLogos, saveOriPlan, undoOriPlan } from "@/state/ori-plan";
import { saveToday, dismissToday, undoToday, TodayStale } from "@/state/ori-today";
import { undoSavedEntry } from "@/state/saved-entry-undo";
import { allowNotificationsCommand } from "@/state/settings-flow-commands";
import { useAtomCommand } from "@/state/use-atom-command";

import { keptScan } from "./kept-scan";
import { saveVoiceEntry, saveVoiceTransfer } from "./ori-save";
import type { SavedVoice, SavedVoiceKind } from "./ori-save";
import { useAccountBrands } from "./use-account-brands";
import { useHandoffHaptics } from "./use-handoff-haptics";
import { useOriExamples } from "./use-ori-examples";
import { useOriGuide } from "./use-ori-guide";
import { useVoiceAccount } from "./use-voice-account";
import { useVoiceCorrections } from "./use-voice-corrections";
import { useVoiceRecorder } from "./use-voice-recorder";

type Filing = NonNullable<ReturnType<typeof savableEntry>>;

const dateAt = (ms: number) => new Date(ms);

const addsEntry = (write: PlanWrite) => write.do === "add" && write.draft.kind === "entry";

interface Saved {
    /** Only an expense or income is worth asking for a rating. */
    asksRating: boolean;
    title: string;
    undo: Effect.Effect<unknown, Error>;
}

interface NewestSave {
    saved: Saved | null;
}

/** The store's rating sheet opens over the Log, so only the newest save asks for it, once its Undo is gone. */
const newestSave: NewestSave = { saved: null };

function savedTitleKey(kind: SavedVoiceKind): TranslatableKey {
    if (kind === "expense") {
        return "voice.saved.expense";
    }
    if (kind === "income") {
        return "voice.saved.income";
    }
    return "voice.saved.transfer";
}

function selectedTransferAccountId(
    transfer: ResolvedVoiceTransfer | null,
    target: "from" | "to" | null
): string | null {
    if (target === "from") {
        return transfer?.fromAccount?.id ?? null;
    }
    if (target === "to") {
        return transfer?.toAccount?.id ?? null;
    }
    return null;
}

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

function requestTextOf(phase: VoicePhase, heard: string | null, lastSaid: string | null): string | null {
    if (phase.kind === "idle" || phase.kind === "starting" || phase.kind === "listening") {
        return null;
    }
    if (phase.kind === "review") {
        return heard ?? lastSaid;
    }
    return phase.kind === "failed" ? phase.transcript : phase.text;
}

// The queries read synchronously on mount. Publish their first complete snapshot without remounting the stage.
function TodayReader({ about, publish }: { about?: OriAbout; publish: (result: OriToday) => void }) {
    const result = useOriToday(useDatabase(), useNow(), about);
    useLayoutMirror([result], ([read]) => {
        publish(read);
        return undefined;
    });
    return null;
}

export function OriVoiceScreen() {
    const params = useLocalSearchParams<OriParams>();
    const [origin, restart] = useState(params);
    return <OriSession key={origin.notice} origin={origin} params={params} restart={restart} />;
}

// oxlint-disable-next-line complexity -- one screen composes the review, its pickers and the one save path; the sub-hooks own their state.
function OriSession({
    origin,
    params,
    restart,
}: {
    origin: OriParams;
    params: OriParams;
    restart: (params: OriParams) => void;
}) {
    const router = useRouter();
    const navigation = useNavigation();
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const nowMs = useNow();
    const t = useTranslation();
    const haptics = useHaptics();
    const runFlow = useAtomCommand(voidFlowCommand);
    const runAppFlow = useAtomCommand(voidAppFlowCommand);
    const createAccount = useCreateAccount();
    const entitled = useProEntitled();
    const waitsForRequest = oriWaits(origin);
    const [about, setAbout] = useState(() => noticeAbout(origin));
    const { accounts, categories, context, currency, live, locked, proposal, reading, readPlan, recording } =
        useVoiceRecorder(db, { waits: waitsForRequest });
    const {
        attach,
        cancel,
        finish,
        heard,
        hush,
        level,
        listenAgain,
        partial,
        phase,
        picking,
        reopen,
        retry,
        reviewed,
        sendText,
        sight,
        threadId,
        turns,
    } = recording;

    const latch = useCommitLatch();
    const [saving, setSaving] = useState(false);
    const [slip, setSlip] = useState<{ key: number; notice: SavedNotice } | null>(null);
    const [inputText, setInputText] = useState(() => handedOffWords(origin.token));
    useLayoutMirror([origin.token], ([token]) => {
        clearHandedOffWords(token);
    });
    const inputRef = useRef<OriInputHandle | null>(null);
    const timers = useTimers();
    const [reader, setReader] = useState<ReactNode>(null);
    const [today, setToday] = useState<OriToday | null>(null);
    const [revision, refresh] = useState(0);
    const opening = waitsForRequest && phase.kind === "idle" && inputText === "" && sight === null;
    useMirror([opening, revision, about], ([active, key]) => {
        if (!active) {
            setReader(null);
            setToday(null);
            return undefined;
        }
        return timers.frame(() => setReader(<TodayReader key={key} about={about} publish={setToday} />));
    });
    const holdSave = () => {
        if (!latch.hold()) {
            return false;
        }
        setSaving(true);
        return true;
    };

    const releaseSave = () => {
        latch.release();
        setSaving(false);
    };

    const changeToday = (write: Effect.Effect<unknown, Error>) => {
        if (!holdSave()) {
            return;
        }
        void runFlow(
            write.pipe(
                Effect.tap(() => Effect.sync(() => haptics("success"))),
                Effect.catchCause((cause) =>
                    Effect.sync(() => {
                        if (Cause.squash(cause) instanceof TodayStale) {
                            refresh((value) => value + 1);
                            return;
                        }
                        haptics("error");
                        Alert.alert(t("voice.plan.failed.title"), t("voice.plan.failed.body"));
                    })
                ),
                Effect.ensuring(Effect.sync(releaseSave))
            )
        );
    };
    /** The last request that opened a part of the app. */
    const openedRef = useRef<string | null>(null);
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
    const [textTarget, setTextTarget] = useState<{ field: "merchant" | "details"; target: OriTextTarget } | null>(null);
    /** The row of a plan the category picker is open for. Null picks for the card. */
    const [unfiled, setUnfiled] = useState<ResolvedVoiceEntry | null>(null);
    /** The new account of a plan whose logo is being chosen. */
    const [brandKey, setBrandKey] = useState<string | null>(null);
    const [transferLeg, setTransferLeg] = useState<"from" | "to" | null>(null);

    const examples = useOriExamples(db);
    const guide = useOriGuide(phase, accounts);
    const {
        advance,
        answered,
        brandedWith,
        brandRow,
        editEntry,
        fileRow,
        editTransfer,
        openUnsaved,
        proof,
        replacePlan,
        shown,
        suggestions,
        toggleRow,
        unsaved,
        waiting,
    } = useVoiceCorrections({ phase, proposal, reading, reopen, reviewed, sight, threadId });
    // How each new account stands with its logo is what this returns. The screen does not show it yet.
    useAccountBrands(db, { readPlan, replacePlan, reviewed, saving, work: shown ?? waiting });
    const resolved = shown?.kind === "card" ? shown.draft : null;
    const entry = resolved?.kind === "entry" ? resolved : null;
    const transfer = resolved?.kind === "transfer" ? resolved : null;
    const card = resolved ?? (waiting?.kind === "card" ? waiting.draft : null);
    const cardEntry = card?.kind === "entry" ? card : null;
    const merchantMark = useMerchantMark(
        cardEntry !== null && cardEntry.merchant.trim() !== "" ? cardEntry.merchant : null,
        cardEntry?.domain ?? null
    );

    const lastSaid = [...turns].reverse().find((turn) => turn.kind === "said")?.text ?? null;
    const currentRequest = sight === null ? requestTextOf(phase, heard, lastSaid) : t("voice.photo.request");
    const requestText = waiting === null ? currentRequest : reviewed?.said || t("voice.photo.request");

    const rawTransfer = answered?.draft.kind === "transfer" ? answered.draft : null;
    const fromName = rawTransfer?.fromAccountName ?? null;
    const toName = rawTransfer?.toAccountName ?? null;

    const refusal = phase.kind === "failed" && isLimitRefusal(phase.reason) ? phase.reason : null;
    const limit = useLimitNotice("voiceEntry", refusal);

    useHandoffHaptics(phase.kind);
    useMirror([textTarget], () => {
        if (textTarget !== null) {
            textRef.current?.present();
        }
    });

    const close = () => {
        cancel();
        router.back();
    };

    /** Hands the one on screen to its form. Ori stays open underneath while others wait to be saved. */
    const finishIn = (href: Href) => {
        if (advance()) {
            router.push(href);
        } else {
            router.replace(href);
        }
    };

    const openForm = (draft: ResolvedVoiceEntry, attachment: string | null) => {
        const accountLive =
            draft.accountId === null ||
            live.accountIds.has(draft.accountId) ||
            getAccountById(db, draft.accountId)?.archivedAt === null;
        const receipt = proof?.receipt ?? null;
        finishIn(
            entryHref({
                accountId: accountLive ? (draft.accountId ?? undefined) : undefined,
                accountUnresolved: draft.accountUnresolved || !accountLive,
                amount: draft.amount,
                attachment: attachment === null ? undefined : photoFileName(attachment),
                categoryId: draft.categoryId ?? undefined,
                currency: draft.currency,
                date: draft.date,
                details: draft.details ?? undefined,
                income: draft.income,
                newCategory:
                    draft.pendingCategory === null
                        ? undefined
                        : { name: draft.pendingCategory.name, parentName: draft.pendingCategory.parentName },
                note: draft.merchant,
                receipt: receipt === null ? undefined : (serializeReceipt(receipt) ?? undefined),
                recurrence: draft.recurrence ?? undefined,
            })
        );
    };

    const legSeed = (account: { id: string } | null, unresolved: boolean) => {
        const current = account !== null && live.accountIds.has(account.id);
        return {
            id: current ? account.id : undefined,
            unresolved: unresolved || (account !== null && !current),
        };
    };

    const openTransferForm = (draft: ResolvedVoiceTransfer) => {
        const from = legSeed(draft.fromAccount, draft.fromUnresolved);
        const to = legSeed(draft.toAccount, draft.toUnresolved);
        finishIn({
            params: {
                amount: String(draft.amount),
                currency: draft.currency,
                date: String(draft.date.getTime()),
                fromAccountId: from.id,
                fromUnresolved: from.unresolved ? "1" : undefined,
                note: draft.details ?? undefined,
                toAccountId: to.id,
                toUnresolved: to.unresolved ? "1" : undefined,
            },
            pathname: "/transactions/transfers/create",
        });
    };

    const undo = (saved: Saved) => {
        if (newestSave.saved === saved) {
            newestSave.saved = null;
        }
        void runFlow(logged("Failed to undo what Ori saved")(saved.undo));
    };

    const askForRating = (saved: Saved) => {
        if (saved.asksRating && newestSave.saved === saved) {
            void runFlow(logged("Failed to flag a review ask")(Meta.set(db, "reviewPending", true)));
        }
    };

    const finishSaving = (saved: Saved) => {
        haptics("success");
        newestSave.saved = saved;
        void runFlow(logged("Failed to postpone the review ask")(Meta.set(db, "reviewPending", false)));
        const onClosed = () => askForRating(saved);
        if (advance()) {
            releaseSave();
            setSlip((last) => ({
                key: (last?.key ?? 0) + 1,
                notice: { onClosed, onUndo: () => undo(saved), title: saved.title },
            }));
            return;
        }
        if (navigation.isFocused()) {
            router.back();
        }
        notifyUndoable({
            actionLabel: t("common.undo"),
            duration: UNDO_WINDOW_MS,
            kind: "cleared",
            onActionPress: () => undo(saved),
            onClosed,
            title: saved.title,
        });
    };

    const savedVoice = ({ id, kind }: SavedVoice): Saved => ({
        asksRating: kind !== "transfer",
        title: t(savedTitleKey(kind)),
        undo: undoSavedEntry(db, id),
    });

    const savePlan = (writes: readonly PlanWrite[]) => {
        if (writes.length === 0 || !holdSave()) {
            return;
        }
        const count = writes.length;
        const deletes = writes.every((write) => write.do === "delete");
        const asksSystem = writes.some((write) => isSettingWrite(write) && needsNotifications(write));
        const allowed = asksSystem
            ? fromCommand(allowNotificationsCommand, { onDenied: showDeniedAlert })
            : Effect.succeed(true);
        const saved = fetchPlanLogos(writes).pipe(
            Effect.flatMap((logos) =>
                Effect.tap(saveOriPlan(db, writes, locked, logos), (done) =>
                    dressNewAccounts(db, writes, { logos, saved: done })
                )
            ),
            Effect.map((done) => {
                finishSaving({
                    asksRating: writes.some(addsEntry),
                    title: t(deletes ? "voice.plan.deleted" : "voice.plan.saved", { count }),
                    undo: undoOriPlan(db, done),
                });
                return null;
            })
        );
        void runAppFlow(
            allowed.pipe(
                // Nothing is saved without it: the row said they would get the reminders.
                Effect.flatMap((granted) => (granted ? saved : Effect.sync(releaseSave))),
                Effect.catchCause((cause) =>
                    Effect.logError("Failed to save a plan", cause).pipe(
                        Effect.map(() => {
                            releaseSave();
                            if (phase.kind === "planned") {
                                replacePlan(readPlan(phase), phase);
                            }
                            const error = Cause.squash(cause);
                            Alert.alert(
                                t("voice.plan.failed.title"),
                                error instanceof OriGoalUnvalued
                                    ? t("goals.unvalued.body", { account: error.account })
                                    : t("voice.plan.failed.body")
                            );
                            return null;
                        })
                    )
                )
            )
        );
    };

    const save = (draft: ResolvedVoiceEntry, filing: Filing) => {
        if (!holdSave()) {
            return;
        }
        const attachment = proof === null ? null : keptScan(proof.image);
        void runFlow(
            saveVoiceEntry(db, draft, filing, proof === null ? null : { attachment, receipt: proof.receipt }).pipe(
                Effect.map((saved) => {
                    if (saved === null) {
                        releaseSave();
                        if (navigation.isFocused()) {
                            openForm(draft, attachment);
                        }
                        return null;
                    }
                    finishSaving(savedVoice(saved));
                    return null;
                })
            )
        );
    };

    const saveTransfer = (draft: ResolvedVoiceTransfer, from: { id: string }, to: { id: string }) => {
        if (!holdSave()) {
            return;
        }
        void runFlow(
            saveVoiceTransfer(db, draft, from, to).pipe(
                Effect.map((saved) => {
                    if (saved === null) {
                        releaseSave();
                        if (navigation.isFocused()) {
                            openTransferForm(draft);
                        }
                        return null;
                    }
                    finishSaving(savedVoice(saved));
                    return null;
                })
            )
        );
    };

    const pickEntryAccount = (accountId: string) => {
        if (
            entry !== null &&
            entry.accountId === accountId &&
            entry.spokenAccount === null &&
            !entry.accountUnresolved
        ) {
            return;
        }
        editEntry({ accountId });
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
        onSave: save,
        phase,
    });

    const openAmount = () => {
        if (resolved === null) {
            return;
        }
        setAmountText(numberToNumpad(resolved.amount, minorUnitsFor(resolved.currency)));
        amountRef.current?.present();
    };

    const changeAmountText = (text: string) => {
        setAmountText(text);
        const amount = numpadToNumber(text);
        if (entry !== null) {
            if (entry.amount !== amount) {
                editEntry({ amount });
            }
        } else if (transfer !== null && transfer.amount !== amount) {
            editTransfer({ amount });
        }
    };

    const openDate = () => {
        if (resolved === null) {
            return;
        }
        setDateOpen(true);
    };

    const changeDate = (next: Date) => {
        if (resolved === null) {
            return;
        }
        if (localIsoDate(next, zone) === localIsoDate(resolved.date, zone)) {
            return;
        }
        if (transfer !== null) {
            editTransfer({ date: next });
        } else if (entry !== null) {
            editEntry({ date: next });
        }
    };

    const pressRow = (key: string) => {
        // A logo can take a moment to come, and what is being saved is what was read when the button was tapped.
        if (saving) {
            return;
        }
        const row = shown?.kind === "plan" ? shown.rows.find((candidate) => candidate.key === key) : undefined;
        if (row?.problem?.kind === "needsCategory") {
            setUnfiled(row.problem.draft);
            categoryRef.current?.present();
            return;
        }
        toggleRow(key);
    };

    const newAccounts = shown?.kind === "plan" ? shown.rows.filter(addsAccount) : [];
    const choosing = newAccounts.find(({ key }) => key === brandKey) ?? null;

    const pickBrand = (key: string, brand: Brand | null) => {
        if (!saving) {
            brandRow(key, brand);
        }
    };

    const file = (filing: Filing) => {
        if (unfiled === null) {
            editEntry({ category: filing });
        } else {
            fileRow(unfiled, filing);
        }
    };

    const pickCategory = (category: Category) => {
        categoryRef.current?.dismiss();
        if (
            entry !== null &&
            entry.categoryId === category.id &&
            entry.pendingCategory === null &&
            !entry.categoryUnresolved
        ) {
            return;
        }
        file({ categoryId: category.id, pendingCategory: null });
    };

    const createCategory = (name: string) => {
        categoryRef.current?.dismiss();
        file({ categoryId: null, pendingCategory: pendingCategoryFor(name, null) });
    };

    const openMerchant = () => {
        if (entry === null) {
            return;
        }
        setTextTarget({
            field: "merchant",
            target: {
                maxLength: 80,
                placeholder: t("transaction.sentence.blank.merchant"),
                title: t("transaction.field.merchant"),
                value: entry.merchant,
            },
        });
    };

    const openDetails = () => {
        if (resolved === null) {
            return;
        }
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
    };

    const applyText = (value: string) => {
        if (textTarget === null) {
            return;
        }
        if (textTarget.field === "merchant" && entry !== null) {
            const next = value.trim();
            if (next !== entry.merchant) {
                editEntry({ merchant: next });
            }
            return;
        }
        if (textTarget.field === "details" && resolved !== null) {
            const next = value.trim() === "" ? null : value.trim();
            if (next !== resolved.details) {
                if (resolved.kind === "entry") {
                    editEntry({ details: next });
                } else {
                    editTransfer({ details: next });
                }
            }
        }
    };

    const openTransferAccount = (target: "from" | "to") => {
        if (transfer === null) {
            return;
        }
        setTransferLeg(target);
        transferAccountRef.current?.present();
    };

    const pickTransferAccount = (account: Account | null) => {
        transferAccountRef.current?.dismiss();
        if (account === null || transferLeg === null) {
            return;
        }
        const candidate = { currency: account.currency, id: account.id, name: account.name };
        if (transferLeg === "from") {
            editTransfer({ fromAccount: candidate });
        } else {
            editTransfer({ toAccount: candidate });
        }
    };

    const onSave = () => {
        if (saving) {
            return;
        }
        if (shown?.kind === "plan") {
            const asked = onlyQuestion(shown);
            const { choices, rows: listed } = shown;
            // The button is the answer: it takes the brand and saves.
            const rows = asked === null ? listed : brandedWith(asked.row.key, asked.brand);
            savePlan(chosenWrites({ choices, rows }));
            return;
        }
        if (entry !== null) {
            const filing = stillCurrent(entry, live) ? savableEntry(entry) : null;
            if (filing !== null) {
                save(entry, filing);
                return;
            }
            if (entry.spokenAccount !== null && entry.accountId === null) {
                voiceAccount.openPicker();
                return;
            }
            openForm(entry, proof === null ? null : keptScan(proof.image));
            return;
        }
        if (transfer !== null) {
            const legs = transferStillCurrent(transfer, live) ? savableTransfer(transfer) : null;
            if (legs !== null) {
                saveTransfer(transfer, legs.from, legs.to);
                return;
            }
            openTransferForm(transfer);
        }
    };

    const send = () => {
        const text = inputText.trim();
        if (text === "") {
            return;
        }
        setInputText("");
        // The answer is the card, and the keyboard would cover most of it.
        Keyboard.dismiss();
        sendText(text);
    };

    const pickExample = (text: string) => {
        setInputText("");
        sendText(text);
    };

    // The mic never records someone typing, whichever of the two started first.
    const speak = () => {
        inputRef.current?.blur();
        listenAgain();
    };

    const changeInput = (text: string) => {
        setInputText(text);
        hush();
    };

    const fixText = (text: string) => {
        setInputText(text);
        inputRef.current?.focus();
    };

    const openPlan = () => {
        if (sight !== null) {
            router.push({
                params: { photo: handOff([sight.photo], sight.captureId) },
                pathname: "/installments/scan",
            });
        }
    };

    const waits = unsaved.next !== null;
    // navigate can reuse this route. Only a new tap can replace a settled session, never a later save or reply.
    useOnChange([params.notice], () => {
        const settled =
            phase.kind === "idle" ||
            phase.kind === "answered" ||
            phase.kind === "missed" ||
            (phase.kind === "failed" && !phase.transcript);
        if (params.from === "notice" && settled && !picking && !saving && !waits && !sight && !inputText && !slip) {
            Keyboard.dismiss();
            restart(params);
        }
        return undefined;
    });

    // Leaving this screen discards a card that is not saved yet, so it stays underneath.
    const leaveFor = (href: Href) => (waits ? router.push(href) : router.dismissTo(href));

    const askedFor =
        phase.kind === "missed" && phase.open !== null
            ? openHref(phase.open, { accounts, categories, now: new Date(nowMs), zone })
            : null;
    useOnChange([phase], () => {
        const request = phase.kind === "missed" ? `${threadId}:${phase.order}` : null;
        // Coming back to it, or tapping the mic and thinking better of it, shows the same request again.
        if (askedFor !== null && openedRef.current !== request && navigation.isFocused()) {
            openedRef.current = request;
            leaveFor(askedFor);
        }
        return undefined;
    });

    const manual = () => {
        if (waits) {
            router.push("/transactions/create");
        } else {
            router.replace("/transactions/create");
        }
    };

    const accountName = (id: string) =>
        accounts.find((candidate) => candidate.id === id)?.name ?? getAccountById(db, id)?.name ?? null;
    const categoryName = (id: string) => getCategoryById(db, id)?.name ?? null;

    const questionForEntry = () => {
        if (!entry || saving) {
            return null;
        }
        const account = entry.accountId === null || entry.accountUnresolved;
        const unfiledEntry = (entry.categoryId === null && entry.pendingCategory === null) || entry.categoryUnresolved;
        if (!account && !unfiledEntry) {
            return null;
        }
        const candidates = account
            ? accounts
            : context.categories.filter((category) => category.income === entry.income);
        const names = new Map<string, number>();
        for (const { name } of candidates) {
            const key = name?.trim().toLowerCase();
            if (key) {
                names.set(key, (names.get(key) ?? 0) + 1);
            }
        }
        const choices = candidates
            .flatMap(({ id, name }) => {
                if (!name || names.get(name.trim().toLowerCase()) !== 1) {
                    return [];
                }
                return [
                    {
                        label: name,
                        onPress: () =>
                            account
                                ? pickEntryAccount(id)
                                : editEntry({ category: { categoryId: id, pendingCategory: null } }),
                    },
                ];
            })
            .slice(0, 2);
        if (choices.length === 0) {
            return null;
        }
        const prompt = account ? t(entry.income ? "voice.ask.account" : "voice.ask.payment") : t("voice.ask.category");
        return { choices, prompt };
    };

    return (
        <View className="bg-background flex-1">
            {reader}
            <OriScreenView
                today={{
                    result: today,
                    mathOpen: about?.kind === "short",
                    noticeShown: slip !== null,
                    onDismiss: (dismiss) =>
                        changeToday(
                            dismissToday(db, dismiss).pipe(
                                Effect.tap(() =>
                                    Effect.sync(() => {
                                        if (today?.kind === "matters" && today.matters[0].dismiss.key === dismiss.key) {
                                            setAbout(undefined);
                                        }
                                    })
                                )
                            )
                        ),
                    onChange: (change, title) =>
                        changeToday(
                            saveToday(db, change).pipe(
                                Effect.tap((changes) =>
                                    Effect.sync(() => {
                                        setSlip((last) => ({
                                            key: (last?.key ?? 0) + 1,
                                            notice: {
                                                title,
                                                onClosed: () => undefined,
                                                onUndo: () => changeToday(undoToday(db, changes)),
                                            },
                                        }));
                                    })
                                )
                            )
                        ),
                }}
                accountName={accountName}
                asksAccount={accounts.length > 0}
                answer={
                    phase.kind === "answered" ? (
                        <OriAnswer nowMs={nowMs} onOpen={leaveFor} question={phase.question} />
                    ) : null
                }
                categoryName={categoryName}
                closeDisabled={saving}
                entitled={entitled}
                examples={examples}
                origin={origin}
                fromName={fromName}
                guide={guide}
                inputRef={inputRef}
                inputText={inputText}
                level={level}
                merchantMark={merchantMark}
                onAttach={(source) => {
                    Keyboard.dismiss();
                    attach(source);
                }}
                onCancel={hush}
                question={questionForEntry()}
                onClose={close}
                onEditAccount={() => voiceAccount.openPicker()}
                onEditAmount={openAmount}
                onEditCategory={() => {
                    setUnfiled(null);
                    categoryRef.current?.present();
                }}
                onEditDate={openDate}
                onEditDetails={openDetails}
                onEditFrom={() => openTransferAccount("from")}
                onEditMerchant={openMerchant}
                onEditSchedule={() => setScheduleOpen(true)}
                onEditTo={() => openTransferAccount("to")}
                onExample={pickExample}
                onFixText={fixText}
                onInputChange={changeInput}
                onInputFocus={hush}
                onListenAgain={speak}
                onManual={manual}
                onOpen={leaveFor}
                onOpenAgain={askedFor === null ? null : () => leaveFor(askedFor)}
                onOpenUnsaved={() => {
                    // The save under way would otherwise finish on another one.
                    if (!saving) {
                        openUnsaved();
                    }
                }}
                onPlan={openPlan}
                onRetrySame={retry}
                onSave={onSave}
                onSeePro={() => router.push(paywallHref("captures"))}
                onSend={send}
                onSettings={() => {
                    void runFlow(openAppSettings);
                }}
                onStartListening={speak}
                onStop={finish}
                onPressPlanRow={pressRow}
                planBrands={{
                    onChoose: (key) => {
                        if (!saving) {
                            setBrandKey(key);
                            brandRef.current?.present();
                        }
                    },
                    onPick: pickBrand,
                }}
                overlay={
                    <>
                        <LimitToast feature="voiceEntry" {...limit} />
                        {slip === null ? null : (
                            <OriSavedSlip
                                durationMs={UNDO_WINDOW_MS}
                                key={slip.key}
                                notice={slip.notice}
                                onHide={() => setSlip(null)}
                            />
                        )}
                    </>
                }
                partial={partial}
                phase={phase}
                photo={sight?.photo ?? null}
                requestText={requestText}
                saving={saving}
                shown={shown}
                suggestions={suggestions}
                toName={toName}
                unsaved={unsaved}
                waiting={waiting}
                zone={zone}
            />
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
                suggestedIds={suggestAccounts(accounts, entry?.spokenAccount ?? null).map((candidate) => candidate.id)}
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
                onSelect={pickTransferAccount}
                ref={transferAccountRef}
                selectedId={selectedTransferAccountId(transfer, transferLeg)}
            />
            <CategoryPickerSheet
                db={db}
                income={(unfiled ?? entry)?.income ?? false}
                onCreate={createCategory}
                onSelect={pickCategory}
                ref={categoryRef}
                selectedId={unfiled === null ? (entry?.categoryId ?? null) : null}
            />
            <AmountEntrySheet
                code={resolved?.currency ?? "USD"}
                minorUnits={minorUnitsFor(resolved?.currency ?? "USD")}
                onChange={changeAmountText}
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
                onDone={applyText}
                onDismiss={() => setTextTarget(null)}
                ref={textRef}
                target={textTarget?.target ?? null}
            />
            <OriBrandSheet
                current={choosing === null ? undefined : wornDomain(choosing)}
                onDismiss={() => setBrandKey(null)}
                onPick={(brand) => {
                    if (choosing !== null) {
                        pickBrand(choosing.key, brand);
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
        </View>
    );
}
