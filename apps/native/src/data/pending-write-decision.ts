import { EMAIL_ENTRY_PREFIX } from "@outlayr/money/contract";
import { matchCardAccount } from "@outlayr/money/match-card-account";
import { isMatchableKey, merchantKey } from "@outlayr/money/merchant-key";
import { anchorDayOf, nextDateInZone, RECURRING_TYPE, SETTLE_WINDOW_DAYS } from "@outlayr/money/recurrence";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import { printedCurrency } from "@/domain/autolog-backlog";
import { holdsAutolog } from "@/domain/autolog-cap";
import { detectCurrency } from "@/domain/detect-currency";
import type {
    AutologAccess,
    AutologUsage,
    NotificationDebt,
    PendingWriteLedgerEntry as LedgerEntry,
    WalletCard,
} from "@/domain/meta-values";
import { currencySymbol, roundToMinorUnits } from "@/domain/money";
import {
    cleanMerchant,
    mergeDebtRead,
    mergeNotificationRead,
    parseDebt,
    parseNotification,
} from "@/domain/parse-notification";
import { translateNow } from "@/i18n/runtime";
import type { NotificationReads } from "@/lib/notification-read";
import { autologSourceOf, WALLET_DEDUPE_WINDOW_MS } from "@/lib/queue-file";
import type { AutologSource, PendingWrite } from "@/lib/queue-file";

import { cardStatus } from "./wallet-state-core";

const SETTLE_REPEAT_WINDOW_MS = 4 * 24 * 60 * 60 * 1000;
const REPEATS_ON_SETTLE = /payoneer/i;

const SUBSCRIPTION_SETTLE_WINDOW_MS = SETTLE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const SUBSCRIPTION_PRICE_BAND = { max: 2, min: 0.5 } as const;
// Tag transfers in the existing ledger so transaction lookups never open a fee as the purchase.
export const LOAN_PREFIX = "loan:";
export const AMOUNT_EPSILON = 0.005;
const MAX_MISSED_LANDINGS = 60;

export interface MatchedAccount {
    currency: string;
    id: string;
}

export interface FiledRow {
    accountId: string | null;
    amount: number;
    currency: string | null;
    date: Date;
    id: string;
    income: boolean;
    note: string;
    recurringType: number;
    unreviewed: boolean;
}

export interface AutopayInstallment {
    amount: number;
    currency: string;
    due: Date;
    fromAccountId: string;
    loanId: string;
}

export interface SubscriptionRow {
    accountId: string | null;
    amount: number;
    currency: string | null;
    date: Date;
    id: string;
    note: string;
    recurringAnchorDay: number | null;
    recurringCoefficient: number;
    recurringEndDate: Date | null;
    recurringType: number;
}

export interface SettledOccurrence {
    amount: number;
    currency: string;
    date: Date;
    id: string;
    note: string;
    recurringAnchorDay: number | null;
}

export interface PendingWriteFacts {
    filedAt?: number;
    access: AutologAccess;
    banks: readonly { currency: string; id: string; name: string }[];
    cards: readonly WalletCard[];
    /** Capture ids the server already answered or queued, so the row waits for that answer instead of asking. */
    captured?: ReadonlySet<string>;
    category: { fallback: string | null; known: string | null; lookups: boolean };
    /** The device locale's currency, for a symbol the posting app does not settle. */
    deviceCurrency: string | null;
    filed: readonly FiledRow[];
    ledger: readonly LedgerEntry[];
    ledgerCurrency: string;
    loans: readonly AutopayInstallment[];
    subscriptions: readonly SubscriptionRow[];
    usage: AutologUsage;
}

export interface Filing {
    card: { text: string; waits: boolean } | null;
    key: string | null;
    source: string | undefined;
    wallet: { push: boolean } | null;
}

export type PendingWriteDecision =
    | { filing?: Filing; kind: "duplicate"; relink: boolean; txId: string }
    | { kind: "drop" }
    | { filing: Filing; fromAccountId: string; kind: "loan"; loanId: string }
    | { attach: string | null; filing: Filing; kind: "merge"; txId: string }
    | { account: MatchedAccount | null; filing: Filing; kind: "reverse"; txId: string }
    | { filing: Filing; kind: "settle"; occurrence: SettledOccurrence }
    | { currency: string; filing: Filing; kind: "land"; landing: Date; otherwise: Fresh; parentId: string }
    | Fresh;

type Fresh =
    | { kind: "hold" }
    | {
          account: MatchedAccount | null;
          autolog: AutologSource;
          categoryId: string | null;
          currency: string | null;
          filing: Filing;
          kind: "file";
          logoCandidate: boolean;
          lookup: boolean;
          note: string;
      };

// The card is the sure sign; the key prefixes cover automations built before the card parameter existed.
function fromAutomation(write: PendingWrite): boolean {
    return Boolean(write.card?.trim()) || /^(?:wallet|notification):/.test(write.dedupeKey ?? "");
}

function sourceOf(write: PendingWrite): string | null {
    const kind = /^(wallet|notification):/.exec(write.dedupeKey ?? "")?.[1];
    return kind ? `${kind}:${write.card?.trim().toLowerCase() ?? ""}` : null;
}

// A push nothing could name files under the app that posted it, never under its category. A card the text names
// (Google Wallet's "Visa ••1234") is not an app. The name is a placeholder, so no merchant or logo lookup sees it.
function filedName(write: PendingWrite): string {
    if (!write.text || write.note.trim()) {
        return write.note;
    }
    const app = write.card?.trim();
    return app && !write.text.includes(app) ? app : translateNow("settings.integrations.unnamedPush");
}

export function readNotification(queued: PendingWrite, reads: NotificationReads | undefined): PendingWrite | null {
    if (!queued.text || queued.textRead) {
        return queued;
    }
    const parsed = mergeNotificationRead(queued.text, parseNotification(queued.text), reads?.get(queued.id) ?? null);
    if (!parsed) {
        return null;
    }
    return {
        ...queued,
        amount: parsed.amount,
        amountText: parsed.amountText,
        currencyHint: parsed.currencyHint,
        income: parsed.income || (!parsed.reversal && queued.income),
        note: parsed.merchant ?? "",
        person: parsed.person,
        reversal: parsed.reversal,
    };
}

export function readDebt(queued: PendingWrite, reads: NotificationReads | undefined): NotificationDebt | null {
    if (!queued.text || queued.textRead) {
        return null;
    }
    const debt = mergeDebtRead(queued.text, parseDebt(queued.text), reads?.get(queued.id) ?? null);
    if (!debt) {
        return null;
    }
    return {
        amount: debt.amount,
        amountText: debt.amountText,
        counterparty: debt.counterparty,
        currency: queued.currency?.trim().toUpperCase() || detectCurrency(debt.amountText),
        date: queued.date,
        id: queued.id,
        installment: debt.installment,
        planId: null,
        source: queued.card?.trim() || null,
        text: queued.text,
        verb: debt.verb,
    };
}

export interface OpenPlan {
    currency: string;
    id: string;
    installmentsTotal: number;
    note: string;
    rows: readonly { owed: number; remaining: number; sequence: number; status: "paid" | "partial" | "unpaid" }[];
}

export function matchInstallmentPlan(plans: readonly OpenPlan[], draft: NotificationDebt): string | null {
    const { installment } = draft;
    if (installment === null || draft.verb !== "paidBack") {
        return null;
    }
    const due = plans.filter((plan) => {
        const next = plan.rows
            .filter((row) => row.status !== "paid")
            .reduce<OpenPlan["rows"][number] | null>(
                (first, row) => (first === null || row.sequence < first.sequence ? row : first),
                null
            );
        return (
            (draft.currency === null || plan.currency === draft.currency) &&
            (installment.of === null || plan.installmentsTotal === installment.of) &&
            next?.sequence === installment.number &&
            (Math.abs(next.owed - draft.amount) <= AMOUNT_EPSILON ||
                Math.abs(next.remaining - draft.amount) <= AMOUNT_EPSILON)
        );
    });
    const person = draft.counterparty?.trim().toLowerCase();
    const named = due.length > 1 && person ? due.filter((plan) => plan.note.toLowerCase().includes(person)) : due;
    return named.length === 1 ? (named[0]?.id ?? null) : null;
}

const dateOf = (entry: LedgerEntry) => entry.date ?? entry.at;

// The enqueue id matches with no window (the same id means a replayed queue file); the purchase key is windowed
// because two runs naming one purchase are separate intents.
export function alreadyApplied(ledger: readonly LedgerEntry[], write: PendingWrite): LedgerEntry | null {
    const replayed = ledger.find((entry) => entry.id === write.id);
    if (replayed) {
        return replayed;
    }
    const key = write.dedupeKey?.trim();
    if (!key) {
        return null;
    }
    return (
        ledger.find((entry) => entry.key === key && Math.abs(write.date - dateOf(entry)) <= WALLET_DEDUPE_WINDOW_MS) ??
        null
    );
}

function settleRepeatOf(ledger: readonly LedgerEntry[], write: PendingWrite): LedgerEntry | null {
    const key = write.dedupeKey?.trim();
    if (!key || !REPEATS_ON_SETTLE.test(write.card ?? "")) {
        return null;
    }
    const repeated = (first: LedgerEntry) =>
        ledger.some(
            (other) =>
                other.txId === first.txId &&
                other.id !== first.id &&
                dateOf(other) - dateOf(first) > WALLET_DEDUPE_WINDOW_MS
        );
    return (
        ledger.find(
            (entry) =>
                entry.key === key && Math.abs(write.date - dateOf(entry)) <= SETTLE_REPEAT_WINDOW_MS && !repeated(entry)
        ) ?? null
    );
}

function filedBefore(write: PendingWrite, facts: PendingWriteFacts): LedgerEntry | null {
    const seen = alreadyApplied(facts.ledger, write);
    if (!seen) {
        return settleRepeatOf(facts.ledger, write);
    }
    // A reversed row is a tombstone, but every capture merged into it has already been applied.
    if (facts.ledger.some((entry) => entry.txId === seen.txId && entry.reversal)) {
        return seen;
    }
    return seen.txId === seen.id || facts.filed.some((row) => row.id === seen.txId) ? seen : null;
}

function cardAccount(write: PendingWrite, facts: PendingWriteFacts) {
    const card = write.card?.trim();
    if (!card) {
        return { account: null, asks: false, charged: null };
    }
    const status = cardStatus(card, facts.cards, facts.banks);
    const charged = printedCurrency(write, []);
    const same = charged ? facts.banks.filter((row) => row.currency === charged) : [];
    const account =
        status.account ?? (status.asks ? same.find((row) => row.id === matchCardAccount(card, same)) : undefined);
    return {
        account: account ? { currency: account.currency, id: account.id } : null,
        asks: status.asks && !account,
        charged,
    };
}

function merchantOf(note: string): string {
    return cleanMerchant(note)?.toLowerCase() ?? "";
}

function sameMerchant(a: string, b: string): boolean {
    return a !== "" && b !== "" && (a.includes(b) || b.includes(a));
}

/**
 * The entry a bank email already filed for this charge. It came by sync, so no capture on this phone vouches for it:
 * it needs the exact money and the same merchant or account. In doubt the charge stays its own entry.
 */
function emailedCharge(write: PendingWrite, facts: PendingWriteFacts, account: MatchedAccount | null, code: string) {
    const held = new Set(facts.ledger.map((entry) => entry.txId));
    const merchant = merchantOf(write.note);
    const away = (row: FiledRow) => Math.abs(row.date.getTime() - write.date);
    return (
        facts.filed
            .filter((row) => {
                const filed = merchantOf(row.note);
                const named = sameMerchant(filed, merchant);
                const paid = account !== null && row.accountId === account.id;
                const clashes =
                    (merchant !== "" && filed !== "" && !named) ||
                    (account !== null && row.accountId !== null && !paid);
                return (
                    row.id.startsWith(EMAIL_ENTRY_PREFIX) &&
                    !held.has(row.id) &&
                    away(row) <= WALLET_DEDUPE_WINDOW_MS &&
                    row.income === write.income &&
                    row.currency === code &&
                    Math.abs(row.amount - write.amount) <= AMOUNT_EPSILON &&
                    (named || paid) &&
                    !clashes
                );
            })
            .sort((a, b) => away(a) - away(b))[0] ?? null
    );
}

function sameCharge(write: PendingWrite, facts: PendingWriteFacts, account: MatchedAccount | null, code: string) {
    const source = sourceOf(write);
    if (!source) {
        return null;
    }
    const { ledger } = facts;
    const fed = new Set(ledger.filter((entry) => entry.source === source).map((entry) => entry.txId));
    const ids = new Set(
        ledger
            .filter(
                (entry) =>
                    entry.source !== undefined &&
                    entry.source !== source &&
                    !fed.has(entry.txId) &&
                    Math.abs(write.date - dateOf(entry)) <= WALLET_DEDUPE_WINDOW_MS
            )
            .map((entry) => entry.txId)
    );
    const merchant = merchantOf(write.note);
    const matches = facts.filed
        .filter((row) => {
            if (!ids.has(row.id) || row.income !== write.income) {
                return false;
            }
            if (account && row.accountId && row.accountId !== account.id) {
                return false;
            }
            const filed = merchantOf(row.note);
            const named = sameMerchant(filed, merchant);
            // A different merchant can be the subscription that shared the installment's price, and a loan
            // in another currency is never this debit's twin.
            if (row.id.startsWith(LOAN_PREFIX) && ((merchant && filed && !named) || row.currency !== code)) {
                return false;
            }
            return row.currency === code ? Math.abs(row.amount - write.amount) <= AMOUNT_EPSILON : named;
        })
        .sort((a, b) => Math.abs(a.date.getTime() - write.date) - Math.abs(b.date.getTime() - write.date));
    return matches.find((row) => row.id.startsWith(LOAN_PREFIX)) ?? matches[0] ?? null;
}

const REVERSAL_WINDOW_MS = 72 * 60 * 60 * 1000;

// Older captures can identify the channel without naming a card or bank.
function namedSource(source: string | null | undefined): string | null {
    return source && !/^(?:wallet|notification):\s*$/.test(source) ? source : null;
}

// The account or device currency is only a guess, so the printed unit must fit the charge's own currency. A bare "$"
// fits any dollar: the charge was read from the same app with the same symbol.
function printedFits(amountText: string, code: string): boolean {
    const printed = detectCurrency(amountText);
    if (printed) {
        return printed === code;
    }
    const unit = amountText.replaceAll(/[\d\s.,]/g, "");
    const symbol = currencySymbol(code).replaceAll(/[\s.]/g, "");
    return unit !== "" && (unit === symbol || (unit === "$" && symbol.endsWith("$")));
}

export function reversedMatch(
    write: PendingWrite,
    facts: Pick<PendingWriteFacts, "filed" | "ledger">,
    account: MatchedAccount | null
): FiledRow | null {
    const source = namedSource(sourceOf(write));
    const merchant = merchantKey(write.note);
    const printed = write.amountText?.trim();
    if (!source || !isMatchableKey(merchant) || !printed) {
        return null;
    }
    const candidates = facts.filed.filter((row) => {
        const age = write.date - row.date.getTime();
        if (age < 0 || age > REVERSAL_WINDOW_MS || row.currency === null || !printedFits(printed, row.currency)) {
            return false;
        }
        if (account && row.accountId !== null && account.id !== row.accountId) {
            return false;
        }
        const amountsDiffer =
            roundToMinorUnits(row.amount, row.currency) !== roundToMinorUnits(write.amount, row.currency);
        if (amountsDiffer || merchantKey(row.note) !== merchant) {
            return false;
        }
        const entries = facts.ledger.filter((entry) => entry.txId === row.id);
        if (entries.some((entry) => entry.reversal)) {
            return false;
        }
        const sources = new Set(entries.map((entry) => namedSource(entry.source)));
        sources.delete(null);
        return sources.size === 1 && sources.has(source);
    });
    // A reviewed or scheduled twin could be the charge the bank meant.
    const [row] = candidates;
    return candidates.length === 1 && row?.unreviewed && !row.income && row.recurringType === RECURRING_TYPE.none
        ? row
        : null;
}

export function settleWindow(at: number) {
    return { hi: at + SUBSCRIPTION_SETTLE_WINDOW_MS, lo: at - SUBSCRIPTION_SETTLE_WINDOW_MS };
}

// Wider than the reversal parser on purpose: paying a loan on a reversed debit moves money twice.
// "Cancelado" stays out: in Latin America a "cuota cancelada" is a paid one.
const UNDONE = /\b(?:reversed|voided|reversal|refund(?:ed)?|reverso|anulad[ao]|estornad[ao])\b/iu;

export function canPayLoan(write: PendingWrite): boolean {
    // Only ordinary transactions share a deterministic id across devices adopting an inbox row.
    return (
        !write.id.startsWith("inbound:") &&
        fromAutomation(write) &&
        !write.income &&
        !write.reversal &&
        !UNDONE.test(write.text ?? "")
    );
}

function matchingLoan(write: PendingWrite, facts: PendingWriteFacts, account: MatchedAccount | null, code: string) {
    if (!facts.loans.length || !canPayLoan(write)) {
        return null;
    }
    const amount = roundToMinorUnits(write.amount, code);
    const matches = facts.loans.filter(
        (loan) =>
            loan.currency === code &&
            (!account || account.id === loan.fromAccountId) &&
            Math.abs(amount - loan.amount) <= AMOUNT_EPSILON &&
            Math.abs(write.date - loan.due.getTime()) <= SUBSCRIPTION_SETTLE_WINDOW_MS
    );
    return matches.length === 1 ? matches[0] : null;
}

function openOccurrence(
    write: PendingWrite,
    facts: PendingWriteFacts,
    account: MatchedAccount | null,
    code: string,
    zone: LedgerZone
) {
    const taken = new Set(facts.ledger.map((entry) => entry.txId));
    const { hi, lo } = settleWindow(write.date);
    const rows = facts.subscriptions.filter((row) => row.currency === code);
    const inWindow = (at: Date) => at.getTime() >= lo && at.getTime() <= hi;
    const stored = rows.filter((row) => inWindow(row.date)).map((row) => ({ ...row, landing: null }));
    const landings = rows.flatMap((row) => {
        if (row.recurringType === RECURRING_TYPE.none) {
            return [];
        }
        const advance = (date: Date) =>
            nextDateInZone(zone, date, row.recurringType, row.recurringCoefficient, anchorDayOf(row, zone));
        let landing = advance(row.date);
        for (let missed = 0; landing && landing.getTime() < lo && missed < MAX_MISSED_LANDINGS; missed += 1) {
            landing = advance(landing);
        }
        const ended = row.recurringEndDate != null && landing != null && landing > row.recurringEndDate;
        return landing && inWindow(landing) && !ended ? [{ ...row, date: landing, landing }] : [];
    });
    const merchant = write.note.trim().toLowerCase();
    const named = (note: string) => {
        const filed = note.trim().toLowerCase();
        return merchant !== "" && filed !== "" && (filed.includes(merchant) || merchant.includes(filed));
    };
    const open = [...stored, ...landings].filter(
        (row) => !taken.has(row.id) && (!account || !row.accountId || row.accountId === account.id)
    );
    const byDate = (a: { date: Date }, b: { date: Date }) =>
        Math.abs(a.date.getTime() - write.date) - Math.abs(b.date.getTime() - write.date);
    const samePrice = open
        .filter((row) => Math.abs(row.amount - write.amount) <= AMOUNT_EPSILON)
        .sort((a, b) => Number(named(b.note)) - Number(named(a.note)) || byDate(a, b));
    const repriced = open
        .filter((row) => {
            const ratio = write.amount / row.amount;
            return named(row.note) && ratio >= SUBSCRIPTION_PRICE_BAND.min && ratio <= SUBSCRIPTION_PRICE_BAND.max;
        })
        .sort(byDate);
    return samePrice[0] ?? repriced[0] ?? null;
}

function reverseOrDrop(
    write: PendingWrite,
    facts: PendingWriteFacts,
    account: MatchedAccount | null,
    filing: Filing
): Extract<PendingWriteDecision, { kind: "reverse" | "drop" }> | null {
    if (!write.reversal) {
        return null;
    }
    const reversed = reversedMatch(write, facts, account);
    if (reversed) {
        return { account, filing, kind: "reverse", txId: reversed.id };
    }
    return write.income ? null : { kind: "drop" };
}

function filingCategory(write: PendingWrite, facts: PendingWriteFacts) {
    const { fallback, known, lookups } = facts.category;
    const captured = write.captureId != null && facts.captured?.has(write.captureId) === true;
    // Someone's name says nothing about the purchase, and a web search must never see it.
    const person = write.person === true;
    const lookup = known == null && !captured && !person && lookups && isMatchableKey(merchantKey(write.note));
    const uncategorized = lookup || captured || person;
    return { categoryId: known ?? (uncategorized ? null : fallback), lookup, uncategorized };
}

export function decidePendingWrite(
    write: PendingWrite,
    facts: PendingWriteFacts,
    zone: LedgerZone = DEVICE_ZONE
): PendingWriteDecision {
    const duplicate = filedBefore(write, facts);
    if (duplicate) {
        return { kind: "duplicate", relink: duplicate.id !== write.id, txId: duplicate.txId };
    }
    const { account, asks, charged } = cardAccount(write, facts);
    const currency = printedCurrency(write, [facts.deviceCurrency, write.currencyHint]) ?? account?.currency ?? null;
    const code = currency ?? facts.ledgerCurrency;
    const automated = fromAutomation(write);
    const card = write.card?.trim();
    const filing: Filing = {
        card: card ? { text: card, waits: asks && Boolean(charged) } : null,
        key: write.dedupeKey?.trim() || null,
        source: sourceOf(write) ?? undefined,
        wallet: automated ? { push: Boolean(write.text) } : null,
    };
    const reversal = reverseOrDrop(write, facts, account, filing);
    if (reversal) {
        return reversal;
    }
    // Once the first feed pays an installment, its twin could uniquely match a different loan.
    const twin = automated
        ? (sameCharge(write, facts, account, code) ?? emailedCharge(write, facts, account, code))
        : null;
    if (twin?.id.startsWith(LOAN_PREFIX)) {
        return { filing, kind: "duplicate", relink: true, txId: twin.id };
    }
    // A subscription can match on price alone. Leave it open for its own debit when an autopay is due.
    const loan = matchingLoan(write, facts, account, code);
    if (loan) {
        return { filing, fromAccountId: loan.fromAccountId, kind: "loan", loanId: loan.loanId };
    }
    const { categoryId, lookup, uncategorized } = filingCategory(write, facts);
    if (categoryId == null && !uncategorized) {
        return { kind: "drop" };
    }
    if (twin) {
        return { attach: !twin.accountId && account ? account.id : null, filing, kind: "merge", txId: twin.id };
    }
    const autolog = autologSourceOf(write);
    const note = filedName(write);
    const fresh: Fresh = holdsAutolog(facts.usage, facts.access, autolog, facts.filedAt ?? write.date)
        ? { kind: "hold" }
        : {
              account,
              autolog,
              categoryId,
              currency,
              filing,
              kind: "file",
              logoCandidate: note === write.note && write.person !== true,
              lookup,
              note,
          };
    const occurrence = automated ? openOccurrence(write, facts, account, code, zone) : null;
    if (!occurrence) {
        return fresh;
    }
    if (occurrence.landing) {
        return {
            currency: code,
            filing,
            kind: "land",
            landing: occurrence.landing,
            otherwise: fresh,
            parentId: occurrence.id,
        };
    }
    return {
        filing,
        kind: "settle",
        occurrence: {
            amount: occurrence.amount,
            currency: code,
            date: occurrence.date,
            id: occurrence.id,
            note: occurrence.note,
            recurringAnchorDay: occurrence.recurringAnchorDay,
        },
    };
}
