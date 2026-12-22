import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { namedZone } from "@outlayr/money/zoned-calendar";
import { describe, expect, it, vi, test } from "vite-plus/test";

import {
    stillCurrent,
    suggestAccounts,
    transferStillCurrent,
    judgeSilence,
    localIsoDate,
    MAX_RECORDING_MS,
    NO_SPEECH_TIMEOUT_MS,
    resolveVoiceDraft,
    sameWords,
    shouldPreview,
    turnResult,
    voiceTurnsOf,
    voiceTakeProperties,
    savableEntry,
    savableTransfer,
    spokenDateToLocal,
    startSilenceWatch,
    TRAILING_SILENCE_MS,
} from "./voice-entry";
import { guessedMerchant, overlayArriving } from "./voice-sentence";
import type { VoiceSentence } from "./voice-sentence";

const NOW = new Date(2026, 8, 3, 14, 30, 0);

const DRAFT = {
    accountName: "amex",
    amount: 12.5,
    categoryName: "coffee",
    currency: null,
    date: "2026-09-02",
    details: null,
    domain: "starbucks.com",
    income: false,
    kind: "entry" as const,
    merchant: "Starbucks",
    recurrence: null,
};

const TRANSFER = {
    amount: 500,
    currency: null,
    date: "2026-09-03",
    details: null,
    fromAccountName: "checking",
    kind: "transfer" as const,
    toAccountName: "Savings",
};

const CATEGORIES = [
    { id: "cat-coffee", income: false, name: "Coffee" },
    { id: "cat-salary", income: true, name: "Salary" },
    { id: "cat-refund", income: true, name: "Coffee" },
];

const ACCOUNTS = [
    { currency: "USD", id: "acc-amex", name: "Amex" },
    { currency: "USD", id: "acc-check", name: "Checking" },
    { currency: "EUR", id: "acc-eur", name: "Savings" },
];

const DOUBLED_ACCOUNTS = [...ACCOUNTS, { currency: "USD", id: "acc-amex-2", name: "AMEX" }];

const resolve = (draft: Parameters<typeof resolveVoiceDraft>[0]["draft"]) =>
    resolveVoiceDraft({ accounts: ACCOUNTS, categories: CATEGORIES, currency: "USD", draft, now: NOW });

describe("resolveVoiceDraft", () => {
    it("maps folded names onto ids, on the side of the ledger the draft is on", () => {
        const resolved = resolveVoiceDraft({
            accounts: ACCOUNTS,
            categories: CATEGORIES,
            currency: "USD",
            draft: DRAFT,
            now: NOW,
        });
        expect(resolved).toMatchObject({
            accountId: "acc-amex",
            categoryId: "cat-coffee",
            currency: "USD",
            date: new Date(2026, 8, 2, 12, 0, 0, 0),
            kind: "entry",
            recurrence: null,
        });
    });

    it("rounds the amount to the currency's minor units, on both kinds", () => {
        expect(resolve({ ...DRAFT, amount: 12.505 })).toMatchObject({ amount: 12.5 });
        expect(resolve({ ...DRAFT, amount: 100.6, currency: "JPY" })).toMatchObject({ amount: 101, currency: "JPY" });
        expect(resolve({ ...TRANSFER, amount: 500.004, toAccountName: "Amex" })).toMatchObject({ amount: 500 });
    });

    it("a spoken cadence becomes the stored recurring type and its multiplier", () => {
        const resolved = resolve({ ...DRAFT, recurrence: { every: 2, unit: "week" } });
        expect(resolved).toMatchObject({ recurrence: { coefficient: 2, type: 2 } });
    });

    it("an income draft matches the income category of the same name, never the expense one", () => {
        const resolved = resolveVoiceDraft({
            accounts: ACCOUNTS,
            categories: CATEGORIES,
            currency: "USD",
            draft: { ...DRAFT, income: true },
            now: NOW,
        });
        expect(resolved).toMatchObject({ categoryId: "cat-refund" });
    });

    it("an account spelled the way the transcriber heard it still lands, unless the spelling fits two", () => {
        const bancamiga = { currency: "VES", id: "acc-bancamiga", name: "Bancamiga" };
        const heard = resolveVoiceDraft({
            accounts: [...ACCOUNTS, bancamiga],
            categories: CATEGORIES,
            currency: "USD",
            draft: { ...DRAFT, accountName: "BancaAmiga" },
            now: NOW,
        });
        expect(heard).toMatchObject({ accountId: "acc-bancamiga", accountUnresolved: false });

        const twoSpellings = resolveVoiceDraft({
            accounts: [...ACCOUNTS, bancamiga, { currency: "USD", id: "acc-banca-amiga", name: "Banca Amiga" }],
            categories: CATEGORIES,
            currency: "USD",
            draft: { ...DRAFT, accountName: "BancaAmiga" },
            now: NOW,
        });
        expect(twoSpellings).toMatchObject({ accountId: null, accountUnresolved: true });
    });

    it("keeps digits apart when an account is heard loosely", () => {
        const resolved = resolveVoiceDraft({
            accounts: [
                { currency: "USD", id: "card-1", name: "Card 1" },
                { currency: "USD", id: "card-11", name: "Card 11" },
            ],
            categories: CATEGORIES,
            currency: "USD",
            draft: { ...DRAFT, accountName: "Card11" },
            now: NOW,
        });
        expect(resolved).toMatchObject({ accountId: "card-11", accountUnresolved: false });
    });

    it("matches a category only by its exact folded name, never by the loose account key", () => {
        expect(resolve({ ...DRAFT, categoryName: "Cofee" })).toMatchObject({ categoryId: null });
    });

    it("a name two accounts or two categories share matches neither", () => {
        const doubled = resolveVoiceDraft({
            accounts: [...ACCOUNTS, { currency: "USD", id: "acc-amex-2", name: "AMEX" }],
            categories: [...CATEGORIES, { id: "cat-coffee-2", income: false, name: "coffee" }],
            currency: "USD",
            draft: DRAFT,
            now: NOW,
        });
        expect(doubled).toMatchObject({ accountId: null, accountUnresolved: true, categoryId: null });
    });

    it("an account named but not placed keeps a categorised draft out of direct save", () => {
        const doubledAccount = resolveVoiceDraft({
            accounts: [...ACCOUNTS, { currency: "USD", id: "acc-amex-2", name: "AMEX" }],
            categories: CATEGORIES,
            currency: "USD",
            draft: DRAFT,
            now: NOW,
        });
        const unnamedAccount = resolve({ ...DRAFT, accountName: null });
        if (doubledAccount.kind !== "entry" || unnamedAccount.kind !== "entry") {
            throw new Error("Expected entry drafts");
        }
        expect(doubledAccount).toMatchObject({ accountUnresolved: true, categoryId: "cat-coffee" });
        expect(savableEntry(doubledAccount)).toBeNull();
        expect(unnamedAccount).toMatchObject({ accountId: null, accountUnresolved: false });
        expect(savableEntry(unnamedAccount)).toStrictEqual({ categoryId: "cat-coffee", pendingCategory: null });
    });

    it("a transfer resolves both accounts and takes the leaving account's currency when none was said", () => {
        const resolved = resolve({ ...TRANSFER, fromAccountName: "Savings", toAccountName: "Amex" });
        expect(resolved).toMatchObject({
            currency: "EUR",
            fromAccount: { id: "acc-eur" },
            kind: "transfer",
            toAccount: { id: "acc-amex" },
        });
    });

    it("a transfer naming one account twice keeps only the source, and marks the destination unresolved", () => {
        const resolved = resolve({ ...TRANSFER, toAccountName: "Checking" });
        expect(resolved).toMatchObject({ fromAccount: { id: "acc-check" }, toAccount: null, toUnresolved: true });
    });

    it("a transfer leg named but not placed is flagged; an unnamed leg is not", () => {
        expect(resolve({ ...TRANSFER, fromAccountName: "Visa" })).toMatchObject({
            fromAccount: null,
            fromUnresolved: true,
            toUnresolved: false,
        });
        expect(resolve({ ...TRANSFER, toAccountName: null })).toMatchObject({ toAccount: null, toUnresolved: false });
        expect(
            resolveVoiceDraft({
                accounts: ACCOUNTS,
                accountsOmitted: true,
                categories: CATEGORIES,
                currency: "USD",
                draft: { ...TRANSFER, toAccountName: null },
                now: NOW,
            })
        ).toMatchObject({ toAccount: null, toUnresolved: true });
    });
});

describe("a spoken account nobody has", () => {
    it("keeps the name for the review only when one was said and no single account matched", () => {
        const placed = resolve(DRAFT);
        const noneSaid = resolve({ ...DRAFT, accountName: null });
        const unknown = resolve({ ...DRAFT, accountName: "  Zelle " });
        const doubled = resolveVoiceDraft({
            accounts: DOUBLED_ACCOUNTS,
            categories: CATEGORIES,
            currency: "USD",
            draft: DRAFT,
            now: NOW,
        });
        expect(placed).toMatchObject({ spokenAccount: null });
        expect(noneSaid).toMatchObject({ spokenAccount: null });
        expect(unknown).toMatchObject({ accountId: null, spokenAccount: "Zelle" });
        expect(doubled).toMatchObject({ accountId: null, spokenAccount: "amex" });
    });

    it("suggests the account a misheard letter points at", () => {
        const suggested = suggestAccounts(ACCOUNTS, "Checkin");
        expect(suggested.map((account) => account.id)).toStrictEqual(["acc-check"]);
    });

    it("suggests both accounts behind a name the loose key could not place", () => {
        const suggested = suggestAccounts(DOUBLED_ACCOUNTS, "amex");
        expect(suggested.map((account) => account.id)).toStrictEqual(["acc-amex", "acc-amex-2"]);
    });

    it("suggests nothing for a name unlike every account", () => {
        expect(suggestAccounts(ACCOUNTS, "Zelle")).toStrictEqual([]);
    });
});

describe("a category the ledger lacks", () => {
    it("becomes a pending category under its proposed parent and is savable without an id", () => {
        const resolved = resolve({ ...DRAFT, categoryName: "Toys", parentCategoryName: "Kids" });
        if (resolved.kind !== "entry") {
            throw new Error("Expected an entry draft");
        }
        expect(resolved.categoryId).toBeNull();
        expect(resolved.pendingCategory).toMatchObject({ name: "Toys", parentName: "Kids" });
        expect(savableEntry(resolved)).toMatchObject({ categoryId: null, pendingCategory: { name: "Toys" } });
    });

    it("is not proposed when the ledger already has the name, even if the name is ambiguous", () => {
        const twice = resolveVoiceDraft({
            accounts: ACCOUNTS,
            categories: [...CATEGORIES, { id: "cat-coffee-2", income: false, name: "coffee" }],
            currency: "USD",
            draft: DRAFT,
            now: NOW,
        });
        expect(twice).toMatchObject({ categoryId: null, pendingCategory: null });
    });
});

describe("savableEntry", () => {
    it("needs a resolved category, an amount that survived rounding, and a merchant", () => {
        const whole = resolve(DRAFT);
        const dust = resolve({ ...DRAFT, amount: 0.001 });
        const uncategorised = resolve({ ...DRAFT, categoryName: null });
        if (whole.kind !== "entry" || dust.kind !== "entry" || uncategorised.kind !== "entry") {
            throw new Error("Expected entry drafts");
        }
        const nameless = resolve({ ...DRAFT, merchant: "  " });
        if (nameless.kind !== "entry") {
            throw new Error("Expected an entry draft");
        }
        expect(savableEntry(whole)).toStrictEqual({ categoryId: "cat-coffee", pendingCategory: null });
        expect(savableEntry(dust)).toBeNull();
        expect(savableEntry(uncategorised)).toBeNull();
        expect(savableEntry(nameless)).toBeNull();
    });
});

describe("savableTransfer", () => {
    it("needs both accounts in the amount's currency; a cross-currency move goes to the editor", () => {
        const same = resolve({ ...TRANSFER, toAccountName: "Amex" });
        const cross = resolve(TRANSFER);
        const missing = resolve({ ...TRANSFER, toAccountName: "Visa" });
        const dust = resolve({ ...TRANSFER, amount: 0.001, toAccountName: "Amex" });
        if (
            same.kind !== "transfer" ||
            cross.kind !== "transfer" ||
            missing.kind !== "transfer" ||
            dust.kind !== "transfer"
        ) {
            throw new Error("Expected transfer drafts");
        }
        expect(savableTransfer(same)).toMatchObject({ from: { id: "acc-check" }, to: { id: "acc-amex" } });
        expect(savableTransfer(cross)).toBeNull();
        expect(savableTransfer(missing)).toBeNull();
        expect(savableTransfer(dust)).toBeNull();
    });
});

describe("spokenDateToLocal", () => {
    it("today keeps the clock; another day lands at local noon; junk is now", () => {
        expect(spokenDateToLocal("2026-09-03", NOW)).toBe(NOW);
        expect(spokenDateToLocal("2026-08-30", NOW)).toStrictEqual(new Date(2026, 7, 30, 12));
        expect(spokenDateToLocal("yesterday", NOW)).toBe(NOW);
    });

    it("localIsoDate is the device calendar, zero-padded", () => {
        expect(localIsoDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    });
});

describe("judgeSilence", () => {
    const TICK_MS = 50;

    function play(stretches: [number, number][]) {
        let judged = { verdict: "keep", watch: startSilenceWatch(0) };
        let at = 0;
        for (const [level, ms] of stretches) {
            for (const end = at + ms; at < end && judged.verdict === "keep";) {
                at += TICK_MS;
                judged = judgeSilence(judged.watch, level, at);
            }
        }
        return { at, verdict: judged.verdict };
    }

    function words(level: number, dip: number, ms: number): [number, number][] {
        return Array.from({ length: Math.round(ms / 350) }, () => [
            [level, 250],
            [dip, 100],
        ]).flat() as [number, number][];
    }

    it("a soft voice in a quiet room is speech, and the pause after it ends the entry", () => {
        const take = play([[0, 1000], ...words(0.16, 0.02, 2100), [0, 10_000]]);
        expect(take.verdict).toBe("finished");
        expect(take.at).toBe(3000 + TRAILING_SILENCE_MS);
    });

    it("a steady café is the room, not a voice; a voice over it keeps the take open until it stops", () => {
        expect(play([[0.35, MAX_RECORDING_MS]])).toStrictEqual({ at: NO_SPEECH_TIMEOUT_MS, verdict: "nothingSaid" });

        const talking = play([[0.35, 1000], ...words(0.75, 0.38, 6300), [0.35, MAX_RECORDING_MS]]);
        expect(talking).toStrictEqual({ at: 7200 + TRAILING_SILENCE_MS, verdict: "finished" });
    });

    it("a murmur that never reads as speech is sent at the timeout; a lone bump is not", () => {
        const murmur: [number, number][] = Array.from({ length: 10 }, (_, i) => [i % 2 === 0 ? 0 : 0.09, 500]);
        expect(play([...murmur, [0, NO_SPEECH_TIMEOUT_MS]])).toStrictEqual({
            at: NO_SPEECH_TIMEOUT_MS,
            verdict: "finished",
        });
        expect(
            play([
                [0, 1000],
                [0.09, 100],
                [0, NO_SPEECH_TIMEOUT_MS],
            ])
        ).toStrictEqual({ at: NO_SPEECH_TIMEOUT_MS, verdict: "nothingSaid" });
    });

    it("the hard cap ends a monologue", () => {
        const syllables: [number, number][] = Array.from({ length: MAX_RECORDING_MS / 300 }, (_, i) => [
            i % 2 === 0 ? 0.7 : 0.05,
            300,
        ]);
        expect(play(syllables)).toStrictEqual({ at: MAX_RECORDING_MS, verdict: "tooLong" });
    });
});

describe("stillCurrent", () => {
    it("is true only while every id the draft resolved to is still in the ledger", () => {
        const live = { accountIds: new Set(["acc-1"]), categoryIds: new Set(["cat-1"]) };
        expect(stillCurrent({ accountId: "acc-1", categoryId: "cat-1" }, live)).toBeTruthy();
        expect(stillCurrent({ accountId: null, categoryId: "cat-1" }, live)).toBeTruthy();
        expect(stillCurrent({ accountId: "acc-gone", categoryId: "cat-1" }, live)).toBeFalsy();
        expect(stillCurrent({ accountId: "acc-1", categoryId: "cat-gone" }, live)).toBeFalsy();
        expect(transferStillCurrent({ fromAccount: { id: "acc-1" }, toAccount: null }, live)).toBeTruthy();
        expect(transferStillCurrent({ fromAccount: { id: "acc-1" }, toAccount: { id: "acc-gone" } }, live)).toBeFalsy();
    });
});

test("sends the Caracas day and resolves yesterday at Caracas noon after Madrid midnight", ({ onTestFinished }) => {
    vi.stubEnv("TZ", "Europe/Madrid");
    onTestFinished(() => {
        vi.unstubAllEnvs();
    });
    const zone = namedZone("America/Caracas");
    if (!zone) {
        throw new Error("missing Caracas zone");
    }
    const now = new Date(2026, 11, 15, 0, 30);
    const today = localIsoDate(now, zone);
    expect(today).toBe("2026-12-14");
    expect(spokenDateToLocal(today, now, zone)).toBe(now);
    const yesterday = resolveVoiceDraft({
        accounts: ACCOUNTS,
        categories: CATEGORIES,
        currency: "USD",
        draft: { ...DRAFT, date: "2026-12-13" },
        now,
        zone,
    });
    expect(yesterday.date).toStrictEqual(new Date("2026-12-13T16:00:00Z"));
});

describe("voice previews", () => {
    it("ignores sentence punctuation and case across languages without changing the amount or time", () => {
        expect(sameWords("  DOCE,  dólares.\nAyer…  ", "doce dólares ayer")).toBe(true);
        expect(sameWords("昨日。 コーヒー！", "昨日 コーヒー")).toBe(true);
        expect(sameWords("1.200", "1200")).toBe(false);
        expect(sameWords("12,50", "1250")).toBe(false);
        expect(sameWords("14:50", "1450")).toBe(false);
    });

    it("reserves the remaining preview for changed words at a likely turn boundary", () => {
        expect(shouldPreview("12,50", undefined, null, 0)).toBe(false);
        expect(shouldPreview("12,50", 0.49, null, 0)).toBe(false);
        expect(shouldPreview("   ", 1, null, 0)).toBe(false);
        expect(shouldPreview("12,50.", 0.9, "12,50", 3)).toBe(false);
        expect(shouldPreview("12,50", 0.5, "1250", 3)).toBe(true);
        expect(shouldPreview("12,50", 1, "1250", 4)).toBe(false);
    });

    const turn = { order: 1, proposed: { draft: DRAFT }, said: "twelve fifty at Starbucks" };

    it("keeps a complete preview and an incomplete final out of review and correction history", () => {
        const preview = { ...turn, provisional: true };
        const incomplete = { ...turn, partial: turn.proposed, proposed: null };
        expect(turnResult(preview)).toBeNull();
        expect(turnResult(incomplete)).toBeNull();
        expect(voiceTurnsOf([preview])).toStrictEqual([]);
        expect(voiceTurnsOf([incomplete])).toStrictEqual([{ kind: "said", order: 1, text: turn.said }]);
        expect(turnResult(turn)).toMatchObject({ draft: DRAFT, kind: "review" });
    });

    it("keeps the transcript on a failed final parse and ignores a failed preview", () => {
        const failed = { ...turn, failed: true, partial: turn.proposed, proposed: null };
        expect(turnResult({ ...failed, provisional: true })).toBeNull();
        expect(turnResult(failed)).toStrictEqual({ kind: "failed", reason: "provider", transcript: turn.said });
        expect(turnResult({ ...turn, proposed: { draft: null } })).toMatchObject({ reason: "unclear" });
    });

    it("does not put an invented description or a quote still being written into the live merchant slot", () => {
        const preview = { ...turn, provisional: true };
        const quoted = { draft: DRAFT, quotes: [{ field: "merchant" as const, text: "Starbucks" }] };
        expect(guessedMerchant(preview)).toBeNull();
        expect(guessedMerchant({ ...preview, partial: quoted, proposed: null })).toBeNull();
        expect(guessedMerchant({ ...preview, proposed: quoted })).toMatchObject({
            mark: "guessed",
            value: "Starbucks",
        });
    });
});

describe("voice take telemetry", () => {
    const take = {
        startedAt: 1000,
        listeningAt: 1100,
        firstWordsAt: 1350,
        lastSpeechAt: 2400,
        finishAt: 3600,
        endedBy: "silence",
        path: "clip",
        previews: 2,
        streamFailure: "offline",
        surface: "onboarding",
        lastPreview: "private speech",
        takeId: "private credit",
    } as const;

    it("reports a recovered clip as drafted without leaking the take or preview into analytics", () => {
        expect(voiceTakeProperties(take, "drafted", 4000)).toStrictEqual({
            outcome: "drafted",
            reason: null,
            ended_by: "silence",
            path: "clip",
            stream_failure: "offline",
            previews: 2,
            start_ms: 100,
            first_words_ms: 350,
            last_speech_to_draft_ms: 1600,
            finish_to_draft_ms: 400,
            surface: "onboarding",
        });
    });

    it("does not count a cancelled or unsuccessful take toward draft latency", () => {
        expect(voiceTakeProperties(take, "cancelled", 4000)).toMatchObject({
            outcome: "cancelled",
            reason: null,
            finish_to_draft_ms: null,
            last_speech_to_draft_ms: null,
        });
        expect(voiceTakeProperties(take, "timeout", 4000)).toMatchObject({
            outcome: "failed",
            reason: "timeout",
            finish_to_draft_ms: null,
        });
        expect(voiceTakeProperties(take, "unclear", 4000)).toMatchObject({ outcome: "unclear" });
        expect(voiceTakeProperties(take, "silent", 4000)).toMatchObject({ outcome: "silent" });
    });
});

describe("overlayArriving", () => {
    const blank: VoiceSentence = {
        account: null,
        amount: null,
        category: null,
        currency: null,
        date: null,
        from: null,
        kind: null,
        merchant: null,
        recurrence: null,
        to: null,
        wasCurrency: null,
    };
    const guess = <T>(value: T) => ({ mark: "guessed" as const, value, was: null });
    const yesterday = guess(new Date(2026, 11, 21));
    const today = guess(new Date(2026, 11, 22));

    it("keeps a heard date and schedule while the draft still holds its defaults", () => {
        const recurrence = guess({ coefficient: 1, type: RECURRING_TYPE.monthly });
        const heard = { ...blank, date: yesterday, kind: "subscription" as const, recurrence };
        const arriving = { ...blank, amount: guess(15.99), date: today, kind: "expense" as const };
        expect(overlayArriving(heard, arriving, false)).toMatchObject({
            amount: { value: 15.99 },
            date: yesterday,
            kind: "subscription",
            recurrence,
        });
        expect(overlayArriving(heard, arriving, true).date).toBe(today);
    });
});
