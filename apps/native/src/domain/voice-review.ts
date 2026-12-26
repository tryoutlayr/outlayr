import { roundMoney } from "@outlayr/money/round";

import type { DraftField, VoiceDraft, VoiceQuote } from "@/lib/cloud-ai";

import type { PendingCategory } from "./category-presets";
import { minorUnitsFor } from "./money";
import type { ReadPlan } from "./ori-plan";
import type {
    AccountCandidate,
    ResolvedRecurrence,
    ResolvedVoiceDraft,
    ResolvedVoiceEntry,
    ResolvedVoiceTransfer,
} from "./voice-entry";

export interface SuggestedVoiceFields {
    account: boolean;
    category: boolean;
    date: boolean;
    from: boolean;
    to: boolean;
}

export interface VoiceEntryCorrections {
    amount?: number;
    merchant?: string;
    category?: { categoryId: string | null; pendingCategory: PendingCategory | null };
    accountId?: string;
    date?: Date;
    recurrence?: ResolvedRecurrence | null;
    details?: string | null;
}

export interface VoiceTransferCorrections {
    amount?: number;
    fromAccount?: AccountCandidate | null;
    toAccount?: AccountCandidate | null;
    date?: Date;
    details?: string | null;
}

export interface VoiceCorrections {
    entry?: VoiceEntryCorrections;
    transfer?: VoiceTransferCorrections;
}

const FIELD_QUOTE = (quotes: readonly VoiceQuote[] | null, field: VoiceQuote["field"]) =>
    quotes !== null && quotes.some((quote) => quote.field === field);

// Quotes tell which fields were spoken; absent quotes leave only accountName, and only when it is missing.
/** What waits for Save: one card, or the rows of a plan. */
export type UnsavedWork = { draft: ResolvedVoiceDraft; kind: "card" } | ({ kind: "plan" } & ReadPlan);

export function suggestedVoiceFields(draft: VoiceDraft, quotes: readonly VoiceQuote[] | null): SuggestedVoiceFields {
    if (draft.kind === "transfer") {
        const accountSaid = FIELD_QUOTE(quotes, "account");
        return {
            account: false,
            category: false,
            date: quotes !== null && !FIELD_QUOTE(quotes, "date"),
            from: quotes === null ? draft.fromAccountName === null : !accountSaid || draft.fromAccountName === null,
            to: quotes === null ? draft.toAccountName === null : !accountSaid || draft.toAccountName === null,
        };
    }
    const accountSaid = FIELD_QUOTE(quotes, "account");
    return {
        account: quotes === null ? draft.accountName === null : !accountSaid || draft.accountName === null,
        category: quotes !== null && !FIELD_QUOTE(quotes, "category"),
        date: quotes !== null && !FIELD_QUOTE(quotes, "date"),
        from: false,
        to: false,
    };
}

function suggestedValues(draft: VoiceDraft): Record<keyof SuggestedVoiceFields, string | null> {
    return draft.kind === "transfer"
        ? { account: null, category: null, date: draft.date, from: draft.fromAccountName, to: draft.toAccountName }
        : { account: draft.accountName, category: draft.categoryName, date: draft.date, from: null, to: null };
}

/** A correction quotes only what it changes, so a field said earlier stays said until its value moves. */
export function carrySuggestedFields(
    before: { draft: VoiceDraft; suggested: SuggestedVoiceFields },
    draft: VoiceDraft,
    suggested: SuggestedVoiceFields
): SuggestedVoiceFields {
    const was = suggestedValues(before.draft);
    const now = suggestedValues(draft);
    const still = (field: keyof SuggestedVoiceFields) =>
        suggested[field] && (before.suggested[field] || was[field] !== now[field]);
    return {
        account: still("account"),
        category: still("category"),
        date: still("date"),
        from: still("from"),
        to: still("to"),
    };
}

function applyEntryCorrections(draft: ResolvedVoiceEntry, corrections: VoiceEntryCorrections): ResolvedVoiceEntry {
    let next = draft;
    if (corrections.amount !== undefined) {
        next = { ...next, amount: corrections.amount };
    }
    if (corrections.merchant !== undefined) {
        const { merchant } = corrections;
        next = { ...next, merchant, domain: merchant === next.merchant ? next.domain : null };
    }
    if (corrections.category !== undefined) {
        next = {
            ...next,
            categoryId: corrections.category.categoryId,
            categoryUnresolved: false,
            pendingCategory: corrections.category.pendingCategory,
        };
    }
    if (corrections.accountId !== undefined) {
        next = { ...next, accountId: corrections.accountId, accountUnresolved: false, spokenAccount: null };
    }
    if (corrections.date !== undefined) {
        next = { ...next, date: corrections.date };
    }
    if (corrections.recurrence !== undefined) {
        next = { ...next, recurrence: corrections.recurrence };
    }
    if (corrections.details !== undefined) {
        next = { ...next, details: corrections.details };
    }
    return next;
}

function applyTransferCorrections(
    draft: ResolvedVoiceTransfer,
    corrections: VoiceTransferCorrections
): ResolvedVoiceTransfer {
    let next = draft;
    if (corrections.amount !== undefined) {
        next = { ...next, amount: corrections.amount };
    }
    if (corrections.fromAccount !== undefined) {
        next = { ...next, fromAccount: corrections.fromAccount, fromUnresolved: corrections.fromAccount === null };
    }
    if (corrections.toAccount !== undefined) {
        next = { ...next, toAccount: corrections.toAccount, toUnresolved: corrections.toAccount === null };
    }
    if (corrections.date !== undefined) {
        next = { ...next, date: corrections.date };
    }
    if (corrections.details !== undefined) {
        next = { ...next, details: corrections.details };
    }
    return next;
}

export function applyVoiceCorrections(draft: ResolvedVoiceDraft, corrections: VoiceCorrections): ResolvedVoiceDraft {
    if (draft.kind === "entry") {
        return corrections.entry === undefined ? draft : applyEntryCorrections(draft, corrections.entry);
    }
    return corrections.transfer === undefined ? draft : applyTransferCorrections(draft, corrections.transfer);
}

/** A hand-typed amount keeps its value when the currency moves, in units the new currency has. */
function carriedAmount(amount: number | undefined, currency: string): number | undefined {
    const carried = amount === undefined ? 0 : roundMoney(amount, minorUnitsFor(currency));
    return carried > 0 ? carried : undefined;
}

/** Keeps a hand-made fix only for fields the newest sentence did not set, even when it set the value read before. */
export function carryVoiceCorrections(
    next: ResolvedVoiceDraft,
    corrections: VoiceCorrections,
    { changed, previous }: { changed: readonly DraftField[]; previous: ResolvedVoiceDraft }
): VoiceCorrections {
    const said = new Set(changed);
    if (previous.kind === "entry" && next.kind === "entry" && corrections.entry !== undefined) {
        const { accountId, amount, category, date, details, merchant, recurrence } = corrections.entry;
        const kept: VoiceEntryCorrections = {
            accountId: said.has("accountName") ? undefined : accountId,
            amount: said.has("amount") ? undefined : carriedAmount(amount, next.currency),
            category: said.has("categoryName") || previous.income !== next.income ? undefined : category,
            date: said.has("date") ? undefined : date,
            details: said.has("details") ? undefined : details,
            merchant: said.has("merchant") ? undefined : merchant,
            recurrence: said.has("recurrence") ? undefined : recurrence,
        };
        return { entry: kept };
    }
    if (previous.kind === "transfer" && next.kind === "transfer" && corrections.transfer !== undefined) {
        const { amount, date, details, fromAccount, toAccount } = corrections.transfer;
        const kept: VoiceTransferCorrections = {
            amount: said.has("amount") ? undefined : carriedAmount(amount, next.currency),
            date: said.has("date") ? undefined : date,
            details: said.has("details") ? undefined : details,
            fromAccount: said.has("accountName") ? undefined : fromAccount,
            toAccount: said.has("toAccountName") ? undefined : toAccount,
        };
        return { transfer: kept };
    }
    return {};
}
