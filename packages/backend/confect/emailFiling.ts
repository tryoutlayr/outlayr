import { isPerson } from "@outlayr/money/account-kind";
import { decimalsFor, isPickableCurrency, isUsdValued } from "@outlayr/money/currency";
import { institutionCurrency, resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { DAY_MS, fixedOffset, fromWall } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { containsTokens } from "@outlayr/money/match-card-account";
import { merchantKey } from "@outlayr/money/merchant-key";
import { roundMoney } from "@outlayr/money/round";

import type { AccountsDoc } from "./_generated/docs";
import type { EmailMoney, EmailRead } from "./lib/emailRead";
import { MAX_AMOUNT } from "./lib/sanitizeLimits";

const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
// The phone's own window for one purchase told twice (WALLET_DEDUPE_WINDOW_MS).
export const SAME_MOMENT_MS = 10 * MINUTE_MS;
// Two of the user's banks announce an instant transfer minutes apart, each on its own clock.
export const PAIR_NEAR_MS = 30 * MINUTE_MS;
// With a shared reference or an account named outright, a transfer may take a weekend to land.
export const PAIR_NAMED_MS = 3 * DAY_MS;
// belo says a withdrawal can take days: a week covers a weekend plus a bank holiday.
export const EXCHANGE_LANDS_MS = 7 * DAY_MS;

export interface Money {
    amount: number;
    currency: string;
}

export const moneyOf = (read: typeof EmailMoney.Type | null): Money | null => {
    const currency = read?.currency.trim().toUpperCase() ?? "";
    if (read === null || !isPickableCurrency(currency)) {
        return null;
    }
    const amount = roundMoney(Math.abs(read.amount), decimalsFor(currency));
    return amount > 0 && amount <= MAX_AMOUNT ? { amount, currency } : null;
};

export const feeOf = (fee: number | null, money: Money | null) =>
    money === null || fee === null ? 0 : roundMoney(Math.abs(fee), decimalsFor(money.currency));

export const totalOf = (money: Money, fee: number) => roundMoney(money.amount + fee, decimalsFor(money.currency));

// A dollar account can hold a dollar-pegged coin: the ledger already values both one to one.
export const fitsCurrency = (account: string, currency: string) =>
    account === currency || (isUsdValued(account) && isUsdValued(currency));

const MIN_REFERENCE = 4;

export const referenceOf = (raw: string | null) => {
    const reference = (raw ?? "")
        .toUpperCase()
        .replaceAll(/[^A-Z0-9]/gu, "")
        .replace(/^0+/u, "");
    return reference.length < MIN_REFERENCE ? null : reference;
};

const SHARED_TAIL = 6;

// Two banks print one transfer's reference at different lengths, so the shorter one may be the other's tail.
export const sharesReference = (left: string | null, right: string | null) => {
    if (left === null || right === null) {
        return false;
    }
    const [short, long] = left.length <= right.length ? [left, right] : [right, left];
    return short === long || (short.length >= SHARED_TAIL && long.endsWith(short));
};

// A phone, an account or an identity number standing where a name should be. "7-Eleven 1234" is left alone.
const LONG_NUMBER = /(?:\b[VEJGP][-\s]?)?\+?\d(?:[\s.-]?\d){5,}/giu;
const MAX_TEXT = 120;

const textOf = (raw: string | null) =>
    [...(raw ?? "").replaceAll(LONG_NUMBER, " ").replaceAll(/\s+/gu, " ").trim()].slice(0, MAX_TEXT).join("");

/** Who was paid. Some alerts name nobody: the entry then takes its category's name, as a phone notification's does. */
export const namesOf = (read: EmailRead) => {
    const counterparty = textOf(read.counterparty);
    const concept = textOf(read.concept);
    return counterparty === "" ? { concept: "", name: concept } : { concept, name: counterparty };
};

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;
const VENEZUELA = fixedOffset(-4 * HOUR_MS);
// An email describes something that just happened, so a clock further off than this was misread.
const OLDEST_MS = 7 * DAY_MS;
const FARTHEST_ZONE_MS = 14 * HOUR_MS;

/**
 * When the movement happened. Venezuelan banks print UTC-4. Any other bank's zone is unknown, so its clock only
 * decides once it is further from the email than a time zone can explain.
 */
export const momentOf = (read: EmailRead, bank: string, sentAt: number, now: number, offsetAt: OffsetAt) => {
    const sent = Math.min(sentAt, now);
    const wall =
        read.localTime !== null && LOCAL_TIME.test(read.localTime) ? Date.parse(`${read.localTime}:00Z`) : Number.NaN;
    if (Number.isNaN(wall)) {
        return { date: sent, localTime: null };
    }
    const venezuelan = [read.money?.currency, read.received?.currency, institutionCurrency(bank)].includes("VES");
    const at = fromWall(wall, venezuelan ? VENEZUELA : offsetAt);
    if (sent - at > OLDEST_MS || at - sent > (venezuelan ? HOUR_MS : FARTHEST_ZONE_MS)) {
        return { date: sent, localTime: null };
    }
    const trusted = venezuelan || sent - at > FARTHEST_ZONE_MS;
    return { date: trusted ? Math.min(at, now) : sent, localTime: read.localTime };
};

export interface Named {
    accountId: string | null;
    // The digits matched, not just the bank: enough to say the money went to this very account.
    sure: boolean;
    // The email names an account and the ledger holds none like it.
    elsewhere: boolean;
}

const NOBODY: Named = { accountId: null, elsewhere: false, sure: false };
const DIGIT_TOKEN = /^\d{2,}$/u;
const FULL_DIGITS = 4;

const heldAt = (accountKey: string, bankKey: string) => {
    if (bankKey === "") {
        return false;
    }
    const domain = resolveInstitutionDomain(bankKey);
    return (domain !== null && resolveInstitutionDomain(accountKey) === domain) || containsTokens(accountKey, bankKey);
};

/**
 * The one ledger account an email names. Digits decide first, then the bank alone when exactly one account in that
 * currency is there and none of its own digits disagree. Two candidates or none leave it to the user.
 */
export const matchEmailAccount = (
    named: { bank: string | null; digits: string | null },
    currency: string | null,
    accounts: readonly AccountsDoc[],
    // Last four digits a bank link already proved for a ledger account.
    linkedDigits: ReadonlyMap<string, readonly string[]>
): Named => {
    const bankKey = merchantKey(named.bank ?? "");
    const digits = (named.digits ?? "").replaceAll(/\D/gu, "").slice(-FULL_DIGITS);
    if (bankKey === "" && digits.length < 2) {
        return NOBODY;
    }
    const usable = accounts
        .filter((row) => row.deletedAt === null && (row.archivedAt ?? null) === null && !isPerson(row))
        .map((row) => {
            const key = merchantKey(row.name);
            return {
                bank: heldAt(key, bankKey),
                currency: row.currency,
                id: row.localId,
                otherBank: resolveInstitutionDomain(key) !== null,
                tails: [
                    ...key.split(" ").filter((token) => DIGIT_TOKEN.test(token)),
                    ...(linkedDigits.get(row.localId) ?? []),
                ],
            };
        });
    const only = (rows: typeof usable) => {
        const inCurrency = rows.filter((row) => currency === null || fitsCurrency(row.currency, currency));
        const [first] = rows.length === 1 ? rows : inCurrency;
        return first !== undefined && (rows.length === 1 || inCurrency.length === 1) ? first : null;
    };
    if (digits.length >= 2) {
        const hits = usable.filter(
            (row) =>
                row.tails.some((tail) => tail.length >= digits.length && tail.endsWith(digits)) &&
                (row.bank || (digits.length === FULL_DIGITS && (bankKey === "" || !row.otherBank)))
        );
        if (hits.length > 0) {
            const hit = only(hits);
            return {
                accountId: hit?.id ?? null,
                elsewhere: false,
                sure: hit !== null && digits.length === FULL_DIGITS,
            };
        }
    }
    const atBank = usable.filter(
        (row) => row.bank && (digits.length < 2 || !row.tails.some((tail) => tail.length >= FULL_DIGITS))
    );
    // By name alone, a dollar movement is not proof of the bolívar account at the same bank.
    const sameMoney = atBank.filter((row) => currency === null || fitsCurrency(row.currency, currency));
    const [first] = sameMoney;
    return {
        accountId: sameMoney.length === 1 && first !== undefined ? first.id : null,
        elsewhere: atBank.length === 0,
        sure: false,
    };
};

// belo and Payoneer each keep a cut, so the arriving coin is a little under the dollars sent: up to 3%, or 5 on a
// small transfer where a flat charge weighs more, and never more than a tenth.
export const smallGap = (sent: number, arrived: number) => {
    const gap = sent - arrived;
    return gap >= 0 && gap <= Math.min(sent * 0.1, Math.max(sent * 0.03, 5));
};

/** One half of a possible move, whichever source logged it. */
export interface Half {
    accountId: string | null;
    // A card pays a shop, never the user's own account. Null when no email says how the money moved.
    byTransfer: boolean | null;
    date: number;
    elsewhere: boolean;
    money: Money | null;
    otherId: string | null;
    received: Money | null;
    reference: string | null;
    toSelf: boolean | null;
}

const equalMoney = (left: Money, right: Money) => left.currency === right.currency && left.amount === right.amount;

// The same sum left one account and reached another. A shared reference or an account named outright proves it days
// later; time alone only counts within minutes.
const sameSum = (out: Half, into: Half): "ask" | "join" | null => {
    const lag = Math.abs(into.date - out.date);
    const near = lag <= PAIR_NEAR_MS;
    const outNames = out.otherId === into.accountId;
    const intoNames = into.otherId === out.accountId;
    const denied =
        (out.otherId !== null && !outNames) || (into.otherId !== null && !intoNames) || out.elsewhere || into.elsewhere;
    if (denied) {
        return near ? "ask" : null;
    }
    if (lag <= PAIR_NAMED_MS && (outNames || intoNames || sharesReference(out.reference, into.reference))) {
        return "join";
    }
    if (!near) {
        return null;
    }
    // Without an email on both sides, equal amounts minutes apart could still be a purchase and a sale.
    return out.byTransfer === true && into.byTransfer === true ? "join" : "ask";
};

/** Whether money that left and money that arrived are one move: "join" is proof, "ask" is a hint for the user. */
export const sameMove = (out: Half, into: Half): "ask" | "join" | null => {
    const lag = into.date - out.date;
    if (into.money === null || (out.accountId !== null && out.accountId === into.accountId)) {
        return null;
    }
    if (out.received !== null) {
        const placed = out.otherId === null || into.accountId === null || out.otherId === into.accountId;
        const inTime = lag >= -DAY_MS && lag <= EXCHANGE_LANDS_MS;
        return placed && inTime && equalMoney(out.received, into.money) ? "join" : null;
    }
    if (out.money === null || out.accountId === null || into.accountId === null) {
        return null;
    }
    if ([out.toSelf, into.toSelf, out.byTransfer, into.byTransfer].includes(false)) {
        return null;
    }
    if (equalMoney(out.money, into.money)) {
        return sameSum(out, into);
    }
    const coins =
        out.money.currency !== into.money.currency &&
        isUsdValued(out.money.currency) &&
        isUsdValued(into.money.currency);
    const named = out.otherId === into.accountId && into.otherId === out.accountId;
    const inTime = lag >= -HOUR_MS && lag <= PAIR_NAMED_MS;
    return coins && named && inTime && smallGap(out.money.amount, into.money.amount) ? "join" : null;
};
