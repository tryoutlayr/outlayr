import { isMatchableKey, knowledgeKeys, merchantKey } from "@outlayr/money/merchant-key";

import { MAX_NAME_LENGTH } from "./enrichment";
import { isKnowledgeKey } from "./lib/merchantTrust";

/**
 * Accounts share the merchant list under a scope of their own, in the place of a currency. A bank and a shop can have
 * one name, and "Taquenos" said for the Takenos wallet must not put its logo on a payee that sells tequeños.
 */
export const accountScope = (regionCode: string | undefined) => `ac${regionCode?.toLowerCase() ?? "ct"}`;

/** Where the shared answer for a company is kept, or null for a name nothing could be looked up by. */
export function accountKeys(company: string, scope: string): readonly [string, ...string[]] | null {
    if ([...company].length > MAX_NAME_LENGTH || !isMatchableKey(merchantKey(company))) {
        return null;
    }
    const [key, ...rest] = knowledgeKeys(company, scope).filter(isKnowledgeKey);
    return key === undefined ? null : [key, ...rest];
}
