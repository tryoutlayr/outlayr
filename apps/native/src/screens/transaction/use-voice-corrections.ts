import { useState } from "react";

import type { ResolvedVoiceDraft } from "@/domain/voice-entry";
import {
    applyVoiceCorrections,
    carrySuggestedFields,
    carryVoiceCorrections,
    suggestedVoiceFields,
} from "@/domain/voice-review";
import type {
    SuggestedVoiceFields,
    VoiceCorrections,
    VoiceEntryCorrections,
    VoiceTransferCorrections,
} from "@/domain/voice-review";
import type { VoicePhase } from "@/hooks/use-voice-entry";

const CORRECTING: ReadonlySet<VoicePhase["kind"]> = new Set(["starting", "listening", "sending", "thinking"]);

type Review = Extract<VoicePhase, { kind: "review" }>;

const NOTHING_SUGGESTED: SuggestedVoiceFields = {
    account: false,
    category: false,
    date: false,
    from: false,
    to: false,
};

interface Held {
    base: ResolvedVoiceDraft | null;
    corrections: VoiceCorrections;
    review: Review | null;
    suggested: SuggestedVoiceFields;
    threadId: string | null;
}

export function useVoiceCorrections({
    phase,
    proposal,
    threadId,
}: {
    phase: VoicePhase;
    proposal: ResolvedVoiceDraft | null;
    threadId: string | null;
}) {
    const review = phase.kind === "review" ? phase : null;
    const [held, setHeld] = useState<Held>(() => ({
        base: proposal,
        corrections: {},
        review,
        suggested: review === null ? NOTHING_SUGGESTED : suggestedVoiceFields(review.draft, review.quotes),
        threadId,
    }));
    let current = held;
    if (review !== null && proposal !== null) {
        if (held.review !== review) {
            // A sentence that describes something new starts clean, even when it lands on the same day or category.
            const { changed } = review;
            const continues = changed !== null && held.threadId !== null && held.threadId === threadId;
            const corrections =
                continues && held.base !== null
                    ? carryVoiceCorrections(proposal, held.corrections, { changed, previous: held.base })
                    : {};
            const quoted = suggestedVoiceFields(review.draft, review.quotes);
            const suggested =
                continues && held.review !== null
                    ? carrySuggestedFields(
                          { draft: held.review.draft, suggested: held.suggested },
                          review.draft,
                          quoted
                      )
                    : quoted;
            current = { base: proposal, corrections, review, suggested, threadId };
        } else if (held.threadId !== threadId) {
            current = { ...held, threadId };
        }
    }
    if (current !== held) {
        setHeld(current);
    }

    const resolved =
        review !== null && proposal !== null && current.review === review
            ? applyVoiceCorrections(proposal, current.corrections)
            : null;

    // The card stays up while the next sentence corrects it, so there is something to look at while speaking.
    const kept =
        current.base !== null && current.threadId === threadId
            ? applyVoiceCorrections(current.base, current.corrections)
            : null;
    const waiting = CORRECTING.has(phase.kind) ? kept : null;
    const unsaved = phase.kind === "answered" || phase.kind === "missed" ? kept : null;

    const editEntry = (patch: VoiceEntryCorrections) => {
        setHeld((latest) => ({
            ...latest,
            corrections: { ...latest.corrections, entry: { ...latest.corrections.entry, ...patch } },
        }));
    };

    const editTransfer = (patch: VoiceTransferCorrections) => {
        setHeld((latest) => ({
            ...latest,
            corrections: { ...latest.corrections, transfer: { ...latest.corrections.transfer, ...patch } },
        }));
    };

    const { corrections, review: answered, suggested } = current;
    const suggestions: SuggestedVoiceFields = {
        account: suggested.account && corrections.entry?.accountId === undefined,
        category: suggested.category && corrections.entry?.category === undefined,
        date: suggested.date && corrections.entry?.date === undefined && corrections.transfer?.date === undefined,
        from: suggested.from && corrections.transfer?.fromAccount === undefined,
        to: suggested.to && corrections.transfer?.toAccount === undefined,
    };
    return { answered, editEntry, editTransfer, resolved, suggestions, unsaved, waiting };
}
