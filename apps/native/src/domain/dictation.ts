import { MAX_STEPS } from "@outlayr/backend/confect/lib/voiceDraft";
import { roundMoney } from "@outlayr/money/round";

import type { VoiceDraft, PlanStep } from "@/lib/cloud-ai";

import { minorUnitsFor } from "./money";
import { foldName, resolveVoiceDraft, savableEntry } from "./voice-entry";
import type { ResolvedVoiceEntry } from "./voice-entry";

export interface DictatedRow {
    original: ResolvedVoiceEntry;
    /** The answer to "Which account?", null for none. It fills the gap while the words name no account. */
    account?: string | null;
    edit?: ResolvedVoiceEntry;
    removed?: boolean;
}

export function dictatedEntries(
    source: { kind: "review"; draft: VoiceDraft } | { kind: "planned"; plan: readonly PlanStep[] },
    context: Omit<Parameters<typeof resolveVoiceDraft>[0], "now" | "draft">,
    now: Date
) {
    const result: ResolvedVoiceEntry[] = [];
    const steps = source.kind === "review" ? [{ do: "add" as const, draft: source.draft }] : source.plan;
    for (const step of steps) {
        if (step.do !== "add" || step.draft.kind !== "entry" || step.draft.recurrence !== null) {
            return null;
        }
        const draft = resolveVoiceDraft({ ...context, draft: step.draft, now });
        if (draft.kind !== "entry") {
            return null;
        }
        const asks = draft.accountId === null && context.accounts.length > 0;
        result.push({ ...draft, accountUnresolved: draft.accountUnresolved || asks });
    }
    return result.length === 0 ? null : result;
}

const named = (a: ResolvedVoiceEntry, b: ResolvedVoiceEntry) => foldName(a.merchant) === foldName(b.merchant);
const priced = (a: ResolvedVoiceEntry, b: ResolvedVoiceEntry) =>
    a.currency === b.currency && a.amount === b.amount && a.income === b.income;

/** Whether a new reading repeats every row of the earlier takes, instead of listing only what is new. */
function repeatsAll(earlier: readonly DictatedRow[], incoming: readonly ResolvedVoiceEntry[]) {
    const left = [...incoming];
    return (
        incoming.length > 1 &&
        earlier.every(({ original }) => {
            const at = left.findIndex((draft) => named(original, draft));
            if (at !== -1) {
                left.splice(at, 1);
            }
            return at !== -1;
        })
    );
}

// A preview is a new reading of the whole sentence. Match each occurrence once, before filling changed slots.
export function mergeDictation(
    rows: readonly DictatedRow[],
    incoming: readonly ResolvedVoiceEntry[],
    {
        beforeTake = 0,
        correction = false,
        final = false,
    }: { beforeTake?: number; correction?: boolean; final?: boolean } = {}
): DictatedRow[] {
    const next = [...rows];
    const first = correction || repeatsAll(rows.slice(0, beforeTake), incoming) ? 0 : beforeTake;
    const remaining = new Set(incoming.keys());
    const open = new Set(rows.keys());
    for (let index = 0; index < first; index += 1) {
        open.delete(index);
    }
    const pair = (matches: (a: ResolvedVoiceEntry, b: ResolvedVoiceEntry) => boolean) => {
        for (const index of open) {
            const row = rows[index];
            if (!row) {
                continue;
            }
            for (const candidate of remaining) {
                const draft = incoming[candidate];
                if (draft && matches(row.original, draft)) {
                    next[index] = row.edit || row.removed ? row : { ...row, original: draft };
                    open.delete(index);
                    remaining.delete(candidate);
                    break;
                }
            }
        }
    };
    pair((a, b) => named(a, b) && priced(a, b) && a.accountId === b.accountId);
    pair((a, b) => named(a, b) && priced(a, b));
    pair(named);
    if (incoming.length >= rows.length - first) {
        pair(priced);
        pair(() => true);
    }
    for (const index of remaining) {
        const draft = incoming[index];
        if (draft) {
            next.push({ original: draft });
        }
    }
    // An extra item heard in an unfinished sentence must not survive a shorter final reading.
    return final
        ? next.filter((row, index) => index < beforeTake || !open.has(index) || row.edit || row.removed)
        : next;
}

const asksAccount = ({ accountUnresolved, spokenAccount }: ResolvedVoiceEntry) =>
    accountUnresolved && spokenAccount === null;

export function rowDraft({ account, edit, original }: DictatedRow): ResolvedVoiceEntry {
    if (edit) {
        return edit;
    }
    return account !== undefined && asksAccount(original)
        ? { ...original, accountId: account, accountUnresolved: false }
        : original;
}

/** One answer to "Which account?" serves every row in that currency that still asks it. */
export function editDictated(
    rows: readonly DictatedRow[],
    selected: DictatedRow,
    edit: ResolvedVoiceEntry
): DictatedRow[] {
    const answered = asksAccount(rowDraft(selected)) && !edit.accountUnresolved;
    return rows.map((row) => {
        if (row === selected) {
            return { ...row, edit };
        }
        const draft = rowDraft(row);
        return answered && !row.edit && asksAccount(draft) && draft.currency === edit.currency
            ? { ...row, account: edit.accountId }
            : row;
    });
}

export function dictationWrites(rows: readonly DictatedRow[]) {
    if (rows.length === 0 || rows.length > MAX_STEPS) {
        return null;
    }
    const writes = rows.map((row) => ({ do: "add" as const, draft: rowDraft(row) }));
    return writes.every(({ draft }) => savableEntry(draft) !== null) ? writes : null;
}

export function dictationTotals(rows: readonly DictatedRow[]) {
    const totals = new Map<string, number>();
    for (const row of rows) {
        const { currency, amount, income } = rowDraft(row);
        const total = (totals.get(currency) ?? 0) + (income ? amount : -amount);
        totals.set(currency, roundMoney(total, minorUnitsFor(currency)));
    }
    return [...totals];
}
