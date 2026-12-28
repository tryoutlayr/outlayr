import { toAccountKind } from "./account-kind";
import { decimalsFor } from "./currency";
import { MAX_INSTALLMENT_COUNT, newInstallmentDraft, upfrontOf } from "./installment-draft";
import type { InstallmentDraft } from "./installment-draft";
import { SHARE_TOLERANCE, termsFromPlan } from "./installment-terms";
import type { InstallmentTerms } from "./installment-terms";
import { installmentAppId } from "./institution-map";
import { roundMoney } from "./round";

const PAY_IN_4: InstallmentTerms = { count: 3, every: "days14", upfront: { share: 0.25 } };
const PAY_IN_3: InstallmentTerms = { count: 2, every: "monthly", upfront: { share: 1 / 3 } };
const CARD: InstallmentTerms = { count: 3, every: "monthly", upfront: { amount: 0 } };

const APP_TERMS: ReadonlyMap<string, InstallmentTerms> = new Map([
    ["affirm", PAY_IN_4],
    ["afterpay", PAY_IN_4],
    ["alma", PAY_IN_3],
    ["atome", PAY_IN_3],
    ["clearpay", PAY_IN_4],
    ["klarna", PAY_IN_4],
    ["scalapay", PAY_IN_3],
    ["sezzle", PAY_IN_4],
    ["zilch", PAY_IN_4],
    ["zip", PAY_IN_4],
]);

/** Starts from the user's last plan on the account, then what the app sells, then a card's monthly charge. */
export function startingDraft(
    account: { readonly kind: string; readonly name: string },
    lastPlan: readonly { amount: number; dueDate: Date; sequence: number }[],
    upfrontAccountId: string | null
): InstallmentDraft {
    const fresh = newInstallmentDraft(upfrontAccountId);
    const appId = toAccountKind(account.kind) === "liability" ? installmentAppId(account.name) : null;
    const preset = appId === null ? CARD : (APP_TERMS.get(appId) ?? fresh);
    return { ...fresh, count: preset.count, every: preset.every, upfront: preset.upfront, ...termsFromPlan(lastPlan) };
}

/** What a person said about a plan. All of its amounts are in the plan's currency. */
export type SaidTerms = Partial<InstallmentTerms & { each: number }>;

// Said in whole units, installments fall a little short of the price ("3 of 33" for 100). No upfront is this small.
const ROUNDED_OFF = 0.1;

/** Lays what was said over the terms the plan starts with, which hold for the rest. */
export function withSaidTerms(
    draft: InstallmentDraft,
    { count, each, every = draft.every, upfront }: SaidTerms,
    price: number,
    currency: string
): InstallmentDraft {
    const said = { ...draft, each: each ?? null, every, upfront: upfront ?? draft.upfront };
    const round = (amount: number) => roundMoney(amount, decimalsFor(currency));
    const splitsEvenly = (left: number) => each !== undefined && left >= 0 && left < each * ROUNDED_OFF;
    const later = price - upfrontOf(said, price, currency);
    if (count === undefined) {
        // The starting number of installments would leave part of the price in none of them.
        const fits = each === undefined ? 0 : Math.round(later / each);
        const covers = each !== undefined && fits >= 1 && fits <= MAX_INSTALLMENT_COUNT;
        return covers && Math.abs(round(later - each * fits)) < each * ROUNDED_OFF
            ? { ...said, count: fits, each: null }
            : said;
    }
    if (upfront !== undefined) {
        return { ...said, count, each: splitsEvenly(round(later - (each ?? 0) * count)) ? null : said.each };
    }
    const left = each === undefined ? 0 : round(price - each * count);
    if (each !== undefined && left >= each * ROUNDED_OFF) {
        return { ...said, count, upfront: { amount: left } };
    }
    // Anything over the price is a fee, which only a fixed installment can carry.
    const fixed = each !== undefined && left < 0 ? each : null;
    // "4 payments" with an app that takes the first of them today is 3 after it.
    const firstToday =
        count > 1 &&
        draft.count > 1 &&
        "share" in draft.upfront &&
        Math.abs(draft.upfront.share * (draft.count + 1) - 1) < SHARE_TOLERANCE;
    if (firstToday) {
        const today = fixed === null ? { share: 1 / count } : { amount: fixed };
        return { ...said, count: count - 1, each: fixed, upfront: today };
    }
    return { ...said, count, each: fixed, upfront: each === undefined ? draft.upfront : { amount: 0 } };
}

/** What was said that still holds in a plan of another currency: an amount is not that many of it. */
export function withoutSaidAmounts({ each: _, upfront, ...terms }: SaidTerms): SaidTerms {
    const holds = upfront !== undefined && ("share" in upfront || upfront.amount === 0);
    return holds ? { ...terms, upfront } : terms;
}
