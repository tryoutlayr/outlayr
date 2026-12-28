import { toAccountKind } from "./account-kind";
import { newInstallmentDraft } from "./installment-draft";
import type { InstallmentDraft } from "./installment-draft";
import { termsFromPlan } from "./installment-terms";
import type { InstallmentTerms } from "./installment-terms";
import { installmentAppId } from "./institution-map";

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
