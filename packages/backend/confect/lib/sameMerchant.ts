import { containsTokens } from "@outlayr/money/match-card-account";
import { merchantKey } from "@outlayr/money/merchant-key";

// `merchantKey` folds the descriptor enough that "ACME*Coffee" still names the row "Coffee" the user logged.
// Whole tokens only: a shared word is not the same merchant ("Pineapple" is not "Apple").
export const sameMerchant = (left: string, right: string) => {
    const a = merchantKey(left);
    const b = merchantKey(right);
    return a !== "" && b !== "" && (containsTokens(a, b) || containsTokens(b, a));
};
