import { useState } from "react";

import type { Brand } from "@/domain/ori-brand";
import {
    brandedRows,
    canStillSave,
    filedRows,
    filingKey,
    standingChoices,
    toggled,
    withBrand,
} from "@/domain/ori-plan";
import type { Filing, PlanBrands, PlanChoices, PlanFilings, PlanReading } from "@/domain/ori-plan";
import type { ResolvedVoiceDraft, ResolvedVoiceEntry } from "@/domain/voice-entry";
import {
    applyVoiceCorrections,
    carrySuggestedFields,
    carryVoiceCorrections,
    suggestedVoiceFields,
} from "@/domain/voice-review";
import type {
    SuggestedVoiceFields,
    UnsavedWork,
    VoiceCorrections,
    VoiceEntryCorrections,
    VoiceTransferCorrections,
} from "@/domain/voice-review";
import type { Reviewed, Sight, VoicePhase } from "@/hooks/use-voice-entry";
import type { ReceiptDraft } from "@/lib/cloud-ai";

const CORRECTING: ReadonlySet<VoicePhase["kind"]> = new Set(["starting", "listening", "sending", "thinking"]);

/** What can show while the last card or plan still waits to be saved. */
const LEAVES_WORK: ReadonlySet<VoicePhase["kind"]> = new Set(["answered", "failed", "missed"]);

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

interface UnsavedCard<Context> {
    base: ResolvedVoiceDraft;
    corrections: VoiceCorrections;
    kind: "card";
    proof: Proof | null;
    review: Review;
    reviewed: Reviewed<Context>;
    suggested: SuggestedVoiceFields;
}

interface UnsavedPlan<Context> {
    brands: PlanBrands;
    choices: PlanChoices;
    filings: PlanFilings;
    kind: "plan";
    reading: PlanReading;
    reviewed: Reviewed<Context>;
}

type Unsaved<Context> = UnsavedCard<Context> | UnsavedPlan<Context>;

/** `held` is the one on screen or right behind it; `shelf` the ones it took the place of. */
interface Work<Context> {
    held: Unsaved<Context> | null;
    shelf: readonly Unsaved<Context>[];
}

const proofOf = ({ receipt }: Review, sight: Sight | null): Proof | null =>
    sight === null || sight.image === null ? null : { image: sight.image, receipt };

function suggestedIn({ draft, quotes }: Review, sight: Sight | null): SuggestedVoiceFields {
    const suggested = suggestedVoiceFields(draft, quotes);
    // A receipt never prints its category.
    return sight === null || draft.kind === "transfer" ? suggested : { ...suggested, category: true };
}

const cardOf = <Context>({ base, corrections }: UnsavedCard<Context>) => applyVoiceCorrections(base, corrections);

const pickedRows = ({ brands, filings, reading }: Pick<UnsavedPlan<unknown>, "brands" | "filings" | "reading">) =>
    brandedRows({ ...reading, rows: filedRows(reading.rows, filings) }, brands);

const shownOf = <Context>(work: Unsaved<Context> | null): UnsavedWork | null => {
    if (work === null) {
        return null;
    }
    return work.kind === "card"
        ? { draft: cardOf(work), kind: "card" }
        : { choices: work.choices, kind: "plan", rows: pickedRows(work) };
};

interface Arrival<Context> {
    proposal: ResolvedVoiceDraft | null;
    reading: PlanReading | null;
    reviewed: Reviewed<Context>;
    sight: Sight | null;
}

/** A pick lasts as long as its row: the same name said again later is a new account. */
const standingBrands = (brands: PlanBrands, { rows }: PlanReading): PlanBrands =>
    new Map([...brands].filter(([picked]) => rows.some(({ key }) => key === picked)));

/** What just came, with the hand-made changes to the one it corrects. */
function arrivedWork<Context>(
    { proposal, reading, reviewed, sight }: Arrival<Context>,
    before: Unsaved<Context> | null
): Unsaved<Context> | null {
    const { phase } = reviewed;
    if (phase.kind === "planned") {
        const { brands, choices, filings } =
            before?.kind === "plan" ? before : { brands: new Map(), choices: new Map(), filings: new Map() };
        return reading === null
            ? null
            : {
                  brands: standingBrands(brands, reading),
                  choices: standingChoices(reading.rows, choices),
                  filings,
                  kind: "plan",
                  reading,
                  reviewed,
              };
    }
    if (proposal === null) {
        return null;
    }
    const quoted = suggestedIn(phase, sight);
    const card = { base: proposal, kind: "card" as const, review: phase, reviewed };
    if (before?.kind !== "card" || phase.changed === null) {
        return { ...card, corrections: {}, proof: proofOf(phase, sight), suggested: quoted };
    }
    const { base, corrections, proof, review, suggested } = before;
    return {
        ...card,
        corrections: carryVoiceCorrections(proposal, corrections, { changed: phase.changed, previous: base }),
        proof: proofOf(phase, sight) ?? proof,
        suggested: carrySuggestedFields({ draft: review.draft, suggested }, phase.draft, quoted),
    };
}

const canWait = <Context>(work: Unsaved<Context>) => work.kind === "card" || canStillSave(work.reading.rows);

/** A sentence that describes something new starts clean and leaves what was there waiting, never discarded. */
function withArrival<Context>(work: Work<Context>, arrival: Arrival<Context>): Work<Context> {
    const { held, shelf } = work;
    const { phase, threadId } = arrival.reviewed;
    const corrects = held !== null && phase.changed !== null && held.reviewed.threadId === threadId;
    const next = arrivedWork(arrival, corrects ? held : null);
    if (next === null) {
        return work;
    }
    return { held: next, shelf: held === null || corrects || !canWait(held) ? shelf : [held, ...shelf] };
}

/** A field the person set by hand is no longer a guess. */
function suggestionsIn<Context>(card: UnsavedCard<Context> | null): SuggestedVoiceFields {
    if (card === null) {
        return NOTHING_SUGGESTED;
    }
    const { corrections, suggested } = card;
    const { entry, transfer } = corrections;
    return {
        account: suggested.account && entry?.accountId === undefined,
        category: suggested.category && entry?.category === undefined,
        date: suggested.date && entry?.date === undefined && transfer?.date === undefined,
        from: suggested.from && transfer?.fromAccount === undefined,
        to: suggested.to && transfer?.toAccount === undefined,
    };
}

export function useVoiceCorrections<Context>({
    phase,
    proposal,
    reading,
    reopen,
    reviewed,
    sight,
    threadId,
}: {
    phase: VoicePhase<Context>;
    proposal: ResolvedVoiceDraft | null;
    reading: PlanReading | null;
    reopen: (reviewed: Reviewed<Context>) => void;
    reviewed: Reviewed<Context> | null;
    sight: Sight | null;
    threadId: string | null;
}) {
    const [work, setWork] = useState<Work<Context>>({ held: null, shelf: [] });
    let current = work;
    if (reviewed !== null && reviewed.phase === phase && work.held?.reviewed.phase !== phase) {
        current = withArrival(work, { proposal, reading, reviewed, sight });
        if (current !== work) {
            setWork(current);
        }
    }
    const { held, shelf } = current;
    const shown = held !== null && held.reviewed.phase === phase ? held : null;
    // The card stays up while the next sentence corrects it, so there is something to look at while speaking.
    const waiting = CORRECTING.has(phase.kind) && held?.reviewed.threadId === threadId ? held : null;
    const behind = held !== null && LEAVES_WORK.has(phase.kind) && canWait(held) ? [held, ...shelf] : shelf;
    const unsaved = shown !== null || LEAVES_WORK.has(phase.kind) ? behind : [];

    const editCard = (change: (corrections: VoiceCorrections) => VoiceCorrections) => {
        setWork((latest) =>
            latest.held?.kind === "card"
                ? { ...latest, held: { ...latest.held, corrections: change(latest.held.corrections) } }
                : latest
        );
    };

    const editEntry = (patch: VoiceEntryCorrections) => {
        editCard((corrections) => ({ ...corrections, entry: { ...corrections.entry, ...patch } }));
    };

    const editTransfer = (patch: VoiceTransferCorrections) => {
        editCard((corrections) => ({ ...corrections, transfer: { ...corrections.transfer, ...patch } }));
    };

    const changePlan = (
        change: (
            plan: UnsavedPlan<Context>
        ) => Partial<Pick<UnsavedPlan<Context>, "brands" | "choices" | "filings" | "reading">>
    ) => {
        setWork((latest) =>
            latest.held?.kind === "plan" ? { ...latest, held: { ...latest.held, ...change(latest.held) } } : latest
        );
    };

    /** Opens the one that waits, and sends the one on screen to the back of the line. */
    const openUnsaved = () => {
        const [next, ...rest] = unsaved;
        if (next === undefined) {
            return;
        }
        setWork({ held: next, shelf: shown === null || !canWait(shown) ? rest : [...rest, shown] });
        reopen(next.reviewed);
    };

    /** Drops the one on screen, done with, for the next that waits. False when none does. */
    const advance = (): boolean => {
        const [next, ...rest] = shelf;
        setWork({ held: next ?? null, shelf: rest });
        if (next === undefined) {
            return false;
        }
        reopen(next.reviewed);
        return true;
    };

    const card = held?.kind === "card" ? held : null;
    return {
        advance,
        answered: card?.review ?? null,
        brandRow: (key: string, brand: Brand | null) =>
            changePlan(({ brands, reading: read }) => ({ brands: withBrand(read, brands, key, brand) })),
        /** The rows on screen with one more brand, for an answer that saves them. */
        brandedWith: (key: string, brand: Brand) =>
            shown?.kind === "plan"
                ? pickedRows({ ...shown, brands: withBrand(shown.reading, shown.brands, key, brand) })
                : [],
        editEntry,
        editTransfer,
        fileRow: (draft: ResolvedVoiceEntry, filing: Filing) =>
            changePlan(({ filings }) => ({ filings: new Map(filings).set(filingKey(draft), filing) })),
        openUnsaved,
        proof: card?.proof ?? null,
        /** Another plan may be up by the time this one is read again, and must keep its own rows. */
        replacePlan: (next: PlanReading, planned: VoicePhase<Context>) =>
            changePlan(({ choices, reviewed: { phase: read } }) =>
                read === planned ? { choices: standingChoices(next.rows, choices), reading: next } : {}
            ),
        shown: shownOf(shown),
        suggestions: suggestionsIn(card),
        toggleRow: (key: string) => changePlan((plan) => ({ choices: toggled(pickedRows(plan), plan.choices, key) })),
        unsaved: { count: unsaved.length, next: shownOf(unsaved[0] ?? null) },
        waiting: shownOf(waiting),
    };
}
