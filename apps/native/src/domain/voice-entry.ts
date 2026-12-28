import { PlanStep } from "@outlayr/backend/confect/lib/voiceDraft";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import type { RecurringType } from "@outlayr/money/recurrence";
import { roundMoney } from "@outlayr/money/round";
import { zonedCalendar, DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import * as Schema from "effect/Schema";

import type { ThreadTurn, VoiceDraft, VoiceQuote, VoiceRecurrence } from "@/lib/cloud-ai";

import { pendingCategoryFor } from "./category-presets";
import type { PendingCategory } from "./category-presets";
import { boundedLevenshtein } from "./edit-distance";
import { minorUnitsFor } from "./money";

export interface ResolvedRecurrence {
    coefficient: number;
    type: RecurringType;
}

export interface ResolvedVoiceEntry {
    accountId: string | null;
    accountUnresolved: boolean;
    categoryUnresolved: boolean;
    amount: number;
    categoryId: string | null;
    currency: string;
    date: Date;
    details: string | null;
    domain: string | null;
    income: boolean;
    kind: "entry";
    merchant: string;
    pendingCategory: PendingCategory | null;
    recurrence: ResolvedRecurrence | null;
    /** The name that was said and matched no single account, kept so the review can offer to create it. */
    spokenAccount: string | null;
}

// A cross-currency move needs a rate nobody speaks, so a `currency` unlike an account's goes to the transfer editor.
export interface ResolvedVoiceTransfer {
    amount: number;
    currency: string;
    date: Date;
    details: string | null;
    fromAccount: AccountCandidate | null;
    fromUnresolved: boolean;
    kind: "transfer";
    toAccount: AccountCandidate | null;
    toUnresolved: boolean;
}

export type ResolvedVoiceDraft = ResolvedVoiceEntry | ResolvedVoiceTransfer;

export interface CategoryCandidate {
    id: string;
    income: boolean;
    name: string | null;
}

export interface AccountCandidate {
    currency: string;
    id: string;
    name: string;
}

interface ResolveArgs {
    accounts: readonly AccountCandidate[];
    /** The prompt did not carry every account, so a draft naming none may name one the model never saw. */
    accountsOmitted?: boolean;
    categoriesOmitted?: boolean;
    categories: readonly CategoryCandidate[];
    currency: string;
    draft: VoiceDraft;
    now: Date;
    zone?: LedgerZone;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Case-insensitive, like `transfer-core.ts:categoryKey`. */
export const foldName = (value: string) => value.trim().toLowerCase();

const COMBINING_MARKS = /\p{M}/gu;
const NOT_NAME_CHAR = /[^\p{L}\p{N}]/gu;
const REPEATED_LETTER = /(\p{L})\1+/gu;

// Matches the server's loose account fallback, so "BancaAmiga" from the model still lands on Bancamiga.
export const nameKey = (value: string) =>
    value
        .normalize("NFD")
        .replaceAll(COMBINING_MARKS, "")
        .toLowerCase()
        .replaceAll(NOT_NAME_CHAR, "")
        .replaceAll("v", "b")
        .replaceAll(REPEATED_LETTER, "$1");

// Today keeps the clock so the entry sorts among today's rows; other days land at noon, clear of DST edges.
export function spokenDateToLocal(date: string, now: Date, zone: LedgerZone = DEVICE_ZONE): Date {
    const match = ISO_DATE.exec(date);
    if (match === null) {
        return now;
    }
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const calendar = zonedCalendar(zone);
    const today = calendar.parts(now.getTime());
    const isToday = year === today.year && month === today.month && day === today.date;
    if (isToday) {
        return now;
    }
    const local = calendar.at(year, month, day, 12);
    return Number.isNaN(local.getTime()) ? now : local;
}

export const RECURRING_TYPE_OF = {
    day: RECURRING_TYPE.daily,
    month: RECURRING_TYPE.monthly,
    week: RECURRING_TYPE.weekly,
    year: RECURRING_TYPE.yearly,
} as const satisfies Record<VoiceRecurrence["unit"], RecurringType>;

export function resolveRecurrence(recurrence: VoiceRecurrence | null): ResolvedRecurrence | null {
    return recurrence === null ? null : { coefficient: recurrence.every, type: RECURRING_TYPE_OF[recurrence.unit] };
}

// Duplicate names are no match: the ledger allows them, and a draft that could land on either is not saved unasked.
export function uniqueMatch<T>(
    candidates: readonly T[],
    name: string | null,
    nameOf: (candidate: T) => string | null,
    { loose = false }: { loose?: boolean } = {}
): T | null {
    if (name == null) {
        return null;
    }
    const matchesBy = (key: (value: string) => string) => {
        const wanted = key(name);
        return candidates.filter((candidate) => {
            const candidateName = nameOf(candidate);
            return candidateName != null && key(candidateName) === wanted;
        });
    };
    const exact = matchesBy(foldName);
    const matches = exact.length > 0 || !loose ? exact : matchesBy(nameKey);
    return matches.length === 1 ? (matches[0] ?? null) : null;
}

const SUGGESTION_LIMIT = 3;
const SHORT_KEY = 5;
// Below this a containment match is noise: every key would "contain" a two-letter name.
const SHORTEST_CONTAINS = 3;

/** How plausible a candidate is for the spoken name, lower first; null when it is not a candidate at all. */
function suggestionScore(key: string, wanted: string): number | null {
    if (key === wanted) {
        return 0;
    }
    if (Math.min(key.length, wanted.length) >= SHORTEST_CONTAINS && (key.includes(wanted) || wanted.includes(key))) {
        return 1;
    }
    const allowed = Math.min(key.length, wanted.length) < SHORT_KEY ? 1 : 2;
    const distance = boundedLevenshtein(key, wanted, allowed);
    return distance <= allowed ? 1 + distance : null;
}

/**
 * Close accounts for a name no account matched: the duplicates that stopped the match, then near spellings.
 * A transcription mishears a letter or two, so the budget grows with the key.
 */
export function suggestAccounts(accounts: readonly AccountCandidate[], spoken: string | null): AccountCandidate[] {
    const wanted = spoken === null ? "" : nameKey(spoken);
    if (wanted.length === 0) {
        return [];
    }
    return accounts
        .flatMap((account) => {
            const score = suggestionScore(nameKey(account.name), wanted);
            return score === null ? [] : [{ account, score }];
        })
        .sort((a, b) => a.score - b.score)
        .slice(0, SUGGESTION_LIMIT)
        .map(({ account }) => account);
}

export function resolveVoiceDraft({
    accounts,
    accountsOmitted = false,
    categories,
    categoriesOmitted = false,
    currency,
    draft,
    now,
    zone = DEVICE_ZONE,
}: ResolveArgs): ResolvedVoiceDraft {
    const findAccount = (name: string | null) =>
        uniqueMatch(accounts, name, (candidate) => candidate.name, { loose: true });

    if (draft.kind === "transfer") {
        const fromAccount = findAccount(draft.fromAccountName);
        const matchedTo = findAccount(draft.toAccountName);
        const toAccount = matchedTo !== null && matchedTo.id === fromAccount?.id ? null : matchedTo;
        const moved = draft.currency ?? fromAccount?.currency ?? currency;
        return {
            amount: roundMoney(draft.amount, minorUnitsFor(moved)),
            currency: moved,
            date: spokenDateToLocal(draft.date, now, zone),
            details: draft.details,
            fromAccount,
            fromUnresolved: draft.fromAccountName === null ? accountsOmitted : fromAccount === null,
            kind: "transfer",
            toAccount,
            toUnresolved: draft.toAccountName === null ? accountsOmitted : toAccount === null,
        };
    }

    const category = uniqueMatch(
        categories.filter((candidate) => candidate.income === draft.income),
        draft.categoryName,
        (candidate) => candidate.name
    );

    const proposed = draft.categoryName;
    const known = (name: string) =>
        categories.some(
            (candidate) =>
                candidate.income === draft.income &&
                candidate.name !== null &&
                foldName(candidate.name) === foldName(name)
        );
    const pendingCategory =
        proposed != null && category === null && !categoriesOmitted && !known(proposed)
            ? pendingCategoryFor(proposed, draft.parentCategoryName ?? null)
            : null;

    const spent = draft.currency ?? currency;
    const account = findAccount(draft.accountName);
    const spoken = draft.accountName?.trim() ?? "";
    return {
        accountId: account?.id ?? null,
        accountUnresolved: draft.accountName === null ? accountsOmitted : account === null,
        amount: roundMoney(draft.amount, minorUnitsFor(spent)),
        categoryId: category?.id ?? null,
        categoryUnresolved: categoriesOmitted,
        currency: spent,
        date: spokenDateToLocal(draft.date, now, zone),
        details: draft.details,
        domain: draft.domain,
        income: draft.income,
        kind: "entry",
        merchant: draft.merchant,
        pendingCategory,
        recurrence: resolveRecurrence(draft.recurrence),
        spokenAccount: account === null && spoken.length > 0 ? spoken : null,
    };
}

// Sync can tombstone a category or account before Save is tapped, and the row would land on a hidden one.
export function stillCurrent(
    draft: { accountId: string | null; categoryId: string | null },
    live: { accountIds: ReadonlySet<string>; categoryIds: ReadonlySet<string> }
): boolean {
    const categoryCurrent = draft.categoryId === null || live.categoryIds.has(draft.categoryId);
    const accountCurrent = draft.accountId === null || live.accountIds.has(draft.accountId);
    return categoryCurrent && accountCurrent;
}

export function transferStillCurrent(
    transfer: { fromAccount: { id: string } | null; toAccount: { id: string } | null },
    live: { accountIds: ReadonlySet<string> }
): boolean {
    const legs = [transfer.fromAccount, transfer.toAccount];
    return legs.every((leg) => leg === null || live.accountIds.has(leg.id));
}

export function savableEntry(
    draft: ResolvedVoiceEntry
): { categoryId: string | null; pendingCategory: PendingCategory | null } | null {
    const named = draft.merchant.trim().length > 0;
    const placed = !(draft.accountUnresolved || draft.categoryUnresolved);
    const filed = draft.categoryId !== null || draft.pendingCategory !== null;
    return filed && draft.amount > 0 && named && placed
        ? { categoryId: draft.categoryId, pendingCategory: draft.pendingCategory }
        : null;
}

export function savableTransfer(draft: ResolvedVoiceTransfer): { from: AccountCandidate; to: AccountCandidate } | null {
    const { fromAccount, toAccount, currency } = draft;
    if (fromAccount === null || toAccount === null || !(draft.amount > 0)) {
        return null;
    }
    return fromAccount.currency === currency && toAccount.currency === currency
        ? { from: fromAccount, to: toAccount }
        : null;
}

// The recorder meters in dBFS (-160 silence to 0 clipping); speech in a quiet room sits between -40 and -10.
const METER_FLOOR_DB = -45;
const METER_CEILING_DB = -8;

export function meterToLevel(metering: number | undefined): number {
    if (metering == null || !Number.isFinite(metering)) {
        return 0;
    }
    const level = (metering - METER_FLOOR_DB) / (METER_CEILING_DB - METER_FLOOR_DB);
    return Math.min(1, Math.max(0, level));
}

const SPEECH_OVER_ROOM = 0.14;
const SPEECH_FLOOR = 0.1;
const SOUND_OVER_ROOM = 0.07;
const SOUND_MS = 300;
const ROOM_WINDOW_MS = 3000;
export const TRAILING_SILENCE_MS = 1200;
export const NO_SPEECH_TIMEOUT_MS = 9000;
export const MAX_RECORDING_MS = 45_000;

export interface SilenceWatch {
    lastSpeechAt: number | null;
    recent: readonly { at: number; level: number }[];
    sampledAt: number;
    soundMs: number;
    startedAt: number;
}

export function startSilenceWatch(at: number): SilenceWatch {
    return { lastSpeechAt: null, recent: [], sampledAt: at, soundMs: 0, startedAt: at };
}

type SilenceVerdict = "keep" | "finished" | "nothingSaid" | "tooLong";

export interface SilenceJudgement {
    verdict: SilenceVerdict;
    watch: SilenceWatch;
}

export function judgeSilence(watch: SilenceWatch, level: number, at: number): SilenceJudgement {
    const elapsed = Math.max(0, at - watch.sampledAt);
    const recent = [...watch.recent.filter((sample) => at - sample.at < ROOM_WINDOW_MS), { at, level }];
    const room = Math.min(...recent.map((sample) => sample.level));
    const speech = level >= Math.max(SPEECH_FLOOR, room + SPEECH_OVER_ROOM);
    const murmur = !speech && level >= room + SOUND_OVER_ROOM;
    const next: SilenceWatch = {
        lastSpeechAt: speech ? at : watch.lastSpeechAt,
        recent,
        sampledAt: at,
        soundMs: murmur ? watch.soundMs + elapsed : watch.soundMs,
        startedAt: watch.startedAt,
    };
    const heardSomething = next.lastSpeechAt !== null || next.soundMs >= SOUND_MS;
    if (at - next.startedAt >= MAX_RECORDING_MS) {
        return { verdict: heardSomething ? "tooLong" : "nothingSaid", watch: next };
    }
    if (next.lastSpeechAt === null) {
        if (at - next.startedAt < NO_SPEECH_TIMEOUT_MS) {
            return { verdict: "keep", watch: next };
        }
        return { verdict: heardSomething ? "finished" : "nothingSaid", watch: next };
    }
    return { verdict: at - next.lastSpeechAt >= TRAILING_SILENCE_MS ? "finished" : "keep", watch: next };
}

export function localIsoDate(now: Date, zone: LedgerZone = DEVICE_ZONE): string {
    return zonedCalendar(zone).dayKey(now.getTime());
}

export type VoiceFailure =
    | "denied"
    | "silent"
    | "unclear"
    | "offline"
    | "timeout"
    | "notConfigured"
    | "unauthenticated"
    | "rateLimited"
    | "notEntitled"
    | "provider"
    | "cameraDenied"
    | "noCamera"
    | "unreadable";

type EndedBy = "tap" | "silence" | "limit";

export interface VoiceTakeMetrics {
    startedAt: number;
    listeningAt: number | null;
    firstWordsAt: number | null;
    lastSpeechAt: number | null;
    finishAt: number | null;
    endedBy: EndedBy | null;
    connectionDropped: boolean;
}

export function voiceTakeProperties(
    take: VoiceTakeMetrics,
    /** "sent" for words a chat took, whose answer is no longer this take's. */
    result: "answered" | "drafted" | "cancelled" | "sent" | VoiceFailure,
    now: number
) {
    const reason =
        result === "answered" || result === "cancelled" || result === "drafted" || result === "sent" ? null : result;
    const draftedAt = result === "drafted" ? now : null;
    return {
        outcome: reason === null || reason === "silent" || reason === "unclear" ? result : "failed",
        reason,
        ended_by: take.endedBy,
        connection_dropped: take.connectionDropped,
        start_ms: take.listeningAt === null ? null : take.listeningAt - take.startedAt,
        first_words_ms: take.firstWordsAt === null ? null : take.firstWordsAt - take.startedAt,
        last_speech_to_draft_ms:
            draftedAt === null || take.lastSpeechAt === null ? null : draftedAt - take.lastSpeechAt,
        finish_to_draft_ms: draftedAt === null || take.finishAt === null ? null : draftedAt - take.finishAt,
    };
}

// Keep in sync with packages/backend/confect/voiceEntry.ts so a changed amount never reuses a preview.
const words = (text: string) =>
    text
        .toLowerCase()
        .replaceAll(/[.,!?;:…。、！？](?=\s|$)/gu, "")
        .trim()
        .replaceAll(/\s+/gu, " ");

export const sameWords = (a: string, b: string) => words(a) === words(b);

export function shouldPreview(text: string, probability: number | undefined, previous: string | null, count: number) {
    return (
        probability !== undefined &&
        probability >= 0.5 &&
        count < 4 &&
        text.trim() !== "" &&
        (previous === null || !sameWords(previous, text))
    );
}

const canCarryOut = Schema.is(PlanStep);

export function turnResult(turn: ThreadTurn | undefined) {
    if (!turn || turn.provisional) {
        return null;
    }
    if (turn.failed) {
        return { kind: "failed", reason: "provider", transcript: turn.said } as const;
    }
    if (turn.proposed === null) {
        return null;
    }
    if (turn.proposed.draft === null) {
        const { plan, question } = turn.proposed;
        // A newer server can send steps this build cannot carry out. The miss that comes along says so.
        if (plan?.every((step) => canCarryOut(step))) {
            const { changed } = turn.proposed;
            return { changed: changed ?? null, kind: "planned", order: turn.order, plan, text: turn.said } as const;
        }
        if (question !== undefined) {
            return { kind: "answered", order: turn.order, question, text: turn.said } as const;
        }
        if (turn.proposed.miss !== undefined) {
            return {
                guide: turn.proposed.guide ?? null,
                handoff: turn.proposed.handoff ?? null,
                kind: "missed",
                miss: turn.proposed.miss,
                open: turn.proposed.open ?? null,
                order: turn.order,
                text: turn.said,
            } as const;
        }
        return { kind: "failed", reason: "unclear", transcript: turn.said } as const;
    }
    return {
        kind: "review",
        changed: turn.proposed.changed ?? null,
        draft: turn.proposed.draft,
        order: turn.order,
        quotes: turn.proposed.quotes ?? null,
        receipt: turn.proposed.receipt ?? null,
    } as const;
}

export type VoiceTurn =
    | { kind: "said"; order: number; text: string }
    | { draft: VoiceDraft | null; kind: "proposed"; order: number };

export function voiceTurnsOf(turns: readonly ThreadTurn[]): VoiceTurn[] {
    return turns.flatMap(({ order, proposed, provisional, said, failed }): VoiceTurn[] => {
        if (provisional) {
            return [];
        }
        const spoken = { kind: "said" as const, order, text: said };
        return failed || proposed === null ? [spoken] : [spoken, { draft: proposed.draft, kind: "proposed", order }];
    });
}

export interface HeardSegment {
    field: VoiceQuote["field"] | null;
    start: number;
    text: string;
}

export function heardSegments(sentence: string, quotes: readonly VoiceQuote[]): HeardSegment[] {
    // Lower-casing can change a string's length (İ); then only exact matches are safe to slice.
    const folded = sentence.toLowerCase();
    const caseless = folded.length === sentence.length;
    const haystack = caseless ? folded : sentence;
    const spans: { end: number; field: VoiceQuote["field"]; start: number }[] = [];
    for (const quote of quotes) {
        const needle = caseless ? quote.text.trim().toLowerCase() : quote.text.trim();
        if (needle.length === 0) {
            continue;
        }
        const overlaps = (at: number) => spans.some((span) => at < span.end && at + needle.length > span.start);
        let start = haystack.indexOf(needle);
        while (start !== -1 && overlaps(start)) {
            start = haystack.indexOf(needle, start + 1);
        }
        if (start !== -1) {
            spans.push({ end: start + needle.length, field: quote.field, start });
        }
    }
    spans.sort((a, b) => a.start - b.start);
    const segments: HeardSegment[] = [];
    let cursor = 0;
    for (const span of spans) {
        if (span.start > cursor) {
            segments.push({ field: null, start: cursor, text: sentence.slice(cursor, span.start) });
        }
        segments.push({ field: span.field, start: span.start, text: sentence.slice(span.start, span.end) });
        cursor = span.end;
    }
    if (cursor < sentence.length) {
        segments.push({ field: null, start: cursor, text: sentence.slice(cursor) });
    }
    return segments;
}
