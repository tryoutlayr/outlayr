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
import { LEAVES_CARD } from "@/hooks/use-voice-entry";
import type { Sight, VoicePhase } from "@/hooks/use-voice-entry";
import type { ReceiptDraft } from "@/lib/cloud-ai";

const CORRECTING: ReadonlySet<VoicePhase["kind"]> = new Set(["starting", "listening", "sending", "thinking"]);

type Review = Extract<VoicePhase, { kind: "review" }>;

const NOTHING_SUGGESTED: SuggestedVoiceFields = {
    account: false,
    category: false,
    date: false,
    from: false,
    to: false,
};

/** The photo a card was read from, which its entry keeps. */
export interface Proof {
    image: ArrayBuffer;
    receipt: ReceiptDraft | null;
}

interface Held {
    base: ResolvedVoiceDraft | null;
    corrections: VoiceCorrections;
    proof: Proof | null;
    review: Review | null;
    suggested: SuggestedVoiceFields;
    threadId: string | null;
}

function proofOf(review: Review | null, sight: Sight | null): Proof | null {
    return review === null || sight === null || sight.image === null
        ? null
        : { image: sight.image, receipt: review.receipt };
}

function suggestedIn({ draft, quotes }: Review, sight: Sight | null): SuggestedVoiceFields {
    const suggested = suggestedVoiceFields(draft, quotes);
    // A receipt never prints its category.
    return sight === null || draft.kind === "transfer" ? suggested : { ...suggested, category: true };
}

export function useVoiceCorrections({
    phase,
    proposal,
    sight,
    threadId,
}: {
    phase: VoicePhase;
    proposal: ResolvedVoiceDraft | null;
    sight: Sight | null;
    threadId: string | null;
}) {
    const review = phase.kind === "review" ? phase : null;
    const [held, setHeld] = useState<Held>(() => ({
        base: proposal,
        corrections: {},
        proof: proofOf(review, sight),
        review,
        suggested: review === null ? NOTHING_SUGGESTED : suggestedIn(review, sight),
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
            const quoted = suggestedIn(review, sight);
            const suggested =
                continues && held.review !== null
                    ? carrySuggestedFields(
                          { draft: held.review.draft, suggested: held.suggested },
                          review.draft,
                          quoted
                      )
                    : quoted;
            const proof = proofOf(review, sight) ?? (continues ? held.proof : null);
            current = { base: proposal, corrections, proof, review, suggested, threadId };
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
    const kept = current.base === null ? null : applyVoiceCorrections(current.base, current.corrections);
    const waiting = CORRECTING.has(phase.kind) && current.threadId === threadId ? kept : null;
    const unsaved = LEAVES_CARD.has(phase.kind) ? kept : null;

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
    return { answered, editEntry, editTransfer, proof: current.proof, resolved, suggestions, unsaved, waiting };
}
