import { DRAFT_FIELDS } from "@outlayr/backend/confect/lib/voiceDraft";

import type { DraftField, VoiceDraft } from "@/lib/cloud-ai";

import type { WaitingChange } from "./ori-chat";
import { brandedRows, chosenWrites, standingChoices } from "./ori-plan";
import type { PlanBrands, PlanChoices, PlanReading, PlanRow, PlanWrite } from "./ori-plan";
import { savableEntry, savableTransfer } from "./voice-entry";
import type { ResolvedVoiceDraft } from "./voice-entry";
import {
    applyVoiceCorrections,
    carrySuggestedFields,
    carryVoiceCorrections,
    suggestedVoiceFields,
} from "./voice-review";
import type { SuggestedVoiceFields, VoiceCorrections } from "./voice-review";

/** A new entry or transfer as it was read, and what the person then set by hand. */
export interface Reviewed {
    base: ResolvedVoiceDraft;
    corrections: VoiceCorrections;
    draft: VoiceDraft;
    /** The change it was read from. A correction by voice gives it another. */
    id: string;
    suggested: SuggestedVoiceFields;
}

/** By the key of the change, which outlives its corrections. */
export type ReviewedByKey = ReadonlyMap<string, Reviewed>;

export interface CarriedChange {
    changeId: string;
    /** Which of the rows its change came to, the ones that are not saved counted too. */
    position: number;
}

export interface DraftRow {
    /** Every change it carries out, the one that won last. */
    carries: readonly CarriedChange[];
    change: WaitingChange;
    reviewed: Reviewed | null;
    row: PlanRow;
}

/** What a save writes, with the changes each write carries out in the same order, and the ones left out for good. */
export interface DraftSave {
    changes: readonly (readonly CarriedChange[])[];
    dropped: readonly string[];
    writes: readonly PlanWrite[];
}

/** What moved between two readings, for a reply that does not say it itself. */
function movedFields(before: VoiceDraft, after: VoiceDraft): DraftField[] {
    const was = new Map(Object.entries(before));
    const now = new Map(Object.entries(after));
    return DRAFT_FIELDS.filter((field) => JSON.stringify(was.get(field)) !== JSON.stringify(now.get(field)));
}

function reviewedAs(
    { changed, id, quotes }: WaitingChange,
    { base, draft, photo }: { base: ResolvedVoiceDraft; draft: VoiceDraft; photo: boolean },
    before: Reviewed | undefined
): Reviewed {
    if (before?.id === id) {
        return { ...before, base };
    }
    const heard = suggestedVoiceFields(draft, quotes);
    // A receipt never prints its category.
    const suggested = photo && draft.kind === "entry" ? { ...heard, category: true } : heard;
    if (before === undefined) {
        return { base, corrections: {}, draft, id, suggested };
    }
    return {
        base,
        corrections: carryVoiceCorrections(base, before.corrections, {
            changed: changed ?? movedFields(before.draft, draft),
            previous: before.base,
        }),
        draft,
        id,
        suggested: carrySuggestedFields(before, draft, suggested),
    };
}

/** The row of a new entry or transfer with what was set by hand. */
function correctedRow(row: PlanRow, draft: ResolvedVoiceDraft): PlanRow {
    const { choice, key, steps } = row;
    const name = draft.kind === "entry" ? draft.merchant.trim() || row.name : row.name;
    const base = { choice, key, name, steps };
    if ((draft.kind === "entry" ? savableEntry(draft) : savableTransfer(draft)) !== null) {
        return { ...base, problem: null, write: { do: "add", draft } };
    }
    if (row.problem === null) {
        return { ...base, problem: { kind: "incomplete" }, write: null };
    }
    const unfiled = row.problem.kind === "needsCategory" && draft.kind === "entry";
    return { ...base, problem: unfiled ? { draft, kind: "needsCategory" } : row.problem, write: null };
}

interface DraftInput {
    /** The new entries and transfers as today's ledger reads them, by change. */
    bases: ReadonlyMap<string, ResolvedVoiceDraft>;
    brands: PlanBrands;
    /** The messages that were a photo. */
    photos: ReadonlySet<string>;
    /** Read from the steps of `waiting`, in the same order. */
    reading: PlanReading;
    reviewed: ReviewedByKey;
    /** Only the ones that arrived whole. */
    waiting: readonly WaitingChange[];
}

/** The rows of everything that waits to be saved, each under the change it carries out. */
export function draftRows({ bases, brands, photos, reading, reviewed, waiting }: DraftInput): DraftRow[] {
    const counted = new Map<string, number>();
    const sources = new Map<string, Omit<DraftRow, "row">>();
    const rows = reading.rows.flatMap((row): PlanRow[] => {
        const change = waiting[row.steps.at(-1) ?? -1];
        if (change === undefined) {
            return [];
        }
        const carries = row.steps.flatMap((step): CarriedChange[] => {
            const changeId = waiting[step]?.id;
            if (changeId === undefined) {
                return [];
            }
            const at = counted.get(changeId) ?? 0;
            counted.set(changeId, at + 1);
            return [{ changeId, position: at }];
        });
        const position = carries.at(-1)?.position ?? 0;
        const key = position === 0 ? change.key : `${change.key}:${position}`;
        const base = bases.get(change.id);
        if (change.step?.do !== "add" || base === undefined) {
            sources.set(key, { carries, change, reviewed: null });
            return [{ ...row, key }];
        }
        const { draft } = change.step;
        const read = reviewedAs(change, { base, draft, photo: photos.has(change.turn) }, reviewed.get(change.key));
        sources.set(key, { carries, change, reviewed: read });
        return [correctedRow({ ...row, key }, applyVoiceCorrections(base, read.corrections))];
    });
    return brandedRows({ ...reading, rows }, brands).flatMap((row) => {
        const source = sources.get(row.key);
        return source === undefined ? [] : [{ ...source, row }];
    });
}

export function draftSave(rows: readonly DraftRow[], choices: PlanChoices): DraftSave {
    const listed = rows.map(({ row }) => row);
    const chosen = new Set(chosenWrites({ choices: standingChoices(listed, choices), rows: listed }));
    const saves = rows.flatMap(({ carries, row: { write } }) =>
        write !== null && chosen.has(write) ? [{ carries, write }] : []
    );
    const saved = new Set(saves.flatMap(({ carries }) => carries.map(({ changeId }) => changeId)));
    const all = new Set(rows.flatMap(({ carries }) => carries.map(({ changeId }) => changeId)));
    return {
        changes: saves.map(({ carries }) => carries),
        dropped: [...all].filter((id) => !saved.has(id)),
        writes: saves.map(({ write }) => write),
    };
}

/** A field the person set by hand is no longer a guess. */
export function stillSuggested({ corrections: { entry, transfer }, suggested }: Reviewed): SuggestedVoiceFields {
    return {
        account: suggested.account && entry?.accountId === undefined,
        category: suggested.category && entry?.category === undefined,
        date: suggested.date && entry?.date === undefined && transfer?.date === undefined,
        from: suggested.from && transfer?.fromAccount === undefined,
        to: suggested.to && transfer?.toAccount === undefined,
    };
}
