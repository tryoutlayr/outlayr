import { serializeReceipt } from "@outlayr/money/receipt";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import type { Database } from "@/db/client";
import type { savableEntry, ResolvedVoiceEntry, ResolvedVoiceTransfer } from "@/domain/voice-entry";
import { saveTransferCommand } from "@/state/accounts-commands";
import { fromCommand } from "@/state/entry-commands";
import { commitEntry } from "@/state/entry-commit";

import { voiceEntryDraft } from "./entry-drafts";
import type { Proof } from "./use-voice-corrections";

type Filing = NonNullable<ReturnType<typeof savableEntry>>;

export type SavedVoiceKind = "expense" | "income" | "transfer";

export interface SavedVoice {
    id: string;
    kind: SavedVoiceKind;
}

export const saveVoiceEntry = Effect.fn("Voice.saveEntry")(function* saveVoiceEntry(
    db: Database,
    draft: ResolvedVoiceEntry,
    filing: Filing,
    /** The photo it was read from, already on disk. */
    kept: { attachment: string | null; receipt: Proof["receipt"] } | null
) {
    const attachment = kept?.attachment ?? null;
    const receipt = kept?.receipt ?? null;
    const outcome = yield* commitEntry({
        attachments: attachment === null ? [] : [{ id: null, imageKey: null, imageUri: attachment, name: null }],
        db,
        draft: {
            ...voiceEntryDraft(draft, filing.categoryId),
            receipt: receipt === null ? null : serializeReceipt(receipt),
        },
        pendingCategory: filing.pendingCategory ?? undefined,
        source: kept === null ? "voice" : "scan",
    });
    if (outcome.kind === "failed") {
        return null;
    }
    return {
        id: outcome.id,
        kind: draft.income ? "income" : "expense",
    } satisfies SavedVoice;
});

export const saveVoiceTransfer = Effect.fn("Voice.saveTransfer")(function* saveVoiceTransfer(
    db: Database,
    draft: ResolvedVoiceTransfer,
    from: { id: string },
    to: { id: string }
) {
    const created = yield* fromCommand(saveTransferCommand, {
        db,
        id: null,
        input: {
            date: draft.date,
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: from.id,
            fromAmount: draft.amount,
            fromCurrency: draft.currency,
            note: draft.details ?? "",
            toAccountId: to.id,
            toAmount: draft.amount,
            toCurrency: draft.currency,
        },
        source: "voice",
    }).pipe(Effect.exit);
    if (Exit.isFailure(created)) {
        return null;
    }
    return { id: created.value, kind: "transfer" } satisfies SavedVoice;
});
