import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRef } from "react";
import type { RefObject } from "react";

import type { NewAccountDraft } from "@/components/voice/new-account-sheet";
import type { Database } from "@/db/client";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import { savableEntry, stillCurrent } from "@/domain/voice-entry";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useAccountSaveCapped, useCurrencyBlocked } from "@/hooks/use-pro-gate";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import { useLatest } from "@/lib/lifecycle";
import { createAccountCommand } from "@/state/accounts-commands";
import { useAtomCommand } from "@/state/use-atom-command";

type Filing = NonNullable<ReturnType<typeof savableEntry>>;
type Trigger = Extract<typeof PaywallTrigger.Type, "accounts" | "currencies" | "installment_apps">;

interface VoiceAccountArgs {
    accountPickerRef: RefObject<BottomSheetModal | null>;
    /** The app's currency, behind an entry that named none. */
    currency: string;
    db: Database;
    /** The reviewed entry, including local corrections. */
    entry: ResolvedVoiceEntry | null;
    live: { accountIds: ReadonlySet<string>; categoryIds: ReadonlySet<string> };
    newAccountRef: RefObject<BottomSheetModal | null>;
    onPaywall: (trigger: Trigger) => void;
    onPick: (accountId: string) => void;
    onSave: (draft: ResolvedVoiceEntry, filing: Filing) => void;
    phase: VoicePhase;
}

/**
 * The account a spoken entry did not find, and the sheet that writes one. The picker lives on the screen; this
 * hook keeps the new-account flow and its two-sheet handoff.
 */
export function useVoiceAccount({
    accountPickerRef,
    currency,
    db,
    entry,
    live,
    newAccountRef,
    onPaywall,
    onPick,
    onSave,
    phase,
}: VoiceAccountArgs) {
    const createPending = useRef(false);
    const capped = useAccountSaveCapped();
    const currencyBlocked = useCurrencyBlocked(null);
    const createAccount = useAtomCommand(createAccountCommand);
    const review = phase.kind === "review" ? phase : null;
    const latestReview = useLatest(review);
    const latestEntry = useLatest(entry);

    const openPicker = () => accountPickerRef.current?.present();

    // Two sheets at once fight for the window, so the quick sheet waits for the picker to finish dismissing.
    const startNewAccount = () => {
        createPending.current = true;
        accountPickerRef.current?.dismiss();
    };

    const afterPickerDismiss = () => {
        if (!createPending.current) {
            return;
        }
        createPending.current = false;
        newAccountRef.current?.present();
    };

    const submitNewAccount = async (draft: NewAccountDraft) => {
        const priced = { currency: draft.currency, kind: draft.kind, name: draft.name };
        const trigger = capped(priced, null) ?? (currencyBlocked(priced) ? "currencies" : null);
        if (trigger !== null) {
            newAccountRef.current?.dismiss();
            onPaywall(trigger);
            return false;
        }
        const created = await createAccount({
            balance: draft.balance,
            db,
            draft: { currency: draft.currency, kind: draft.kind, name: draft.name },
        });
        if (!AsyncResult.isSuccess(created)) {
            return false;
        }
        newAccountRef.current?.dismiss();
        const accountId = created.value;
        // A retake while the write was in flight leaves this entry behind; the account stays, the old entry does not.
        if (review === null || latestReview.current !== review) {
            return true;
        }
        onPick(accountId);
        const currentEntry = latestEntry.current;
        if (currentEntry === null) {
            return true;
        }
        const placed = { ...currentEntry, accountId, accountUnresolved: false, spokenAccount: null };
        const filing = savableEntry(placed);
        // The live set is a query behind, so the account just written only counts through the union here.
        const current = stillCurrent(placed, {
            accountIds: new Set([...live.accountIds, accountId]),
            categoryIds: live.categoryIds,
        });
        if (filing !== null && current) {
            onSave(placed, filing);
        }
        return true;
    };

    const sheetCurrency = entry?.currency ?? currency;
    const placedEntry = entry === null ? null : { ...entry, accountUnresolved: false };
    const savesAfterCreate =
        placedEntry !== null && stillCurrent(placedEntry, live) && savableEntry(placedEntry) !== null;

    return {
        afterPickerDismiss,
        openPicker,
        savesAfterCreate,
        sheetCurrency,
        startNewAccount,
        submitNewAccount,
    };
}
