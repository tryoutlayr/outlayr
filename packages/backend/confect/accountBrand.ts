import { isMatchableKey, knowledgeKeys, merchantKey } from "@outlayr/money/merchant-key";

import { MAX_NAME_LENGTH } from "./enrichment";
import { isKnowledgeKey } from "./lib/merchantTrust";

/**
 * Accounts share the merchant list under a scope of their own, in the place of a currency. A bank and a shop can have
 * one name, and "Taquenos" said for the Takenos wallet must not put its logo on a payee that sells tequeños.
 */
export const accountScope = (regionCode: string | undefined) => `ac${regionCode?.toLowerCase() ?? "ct"}`;

const MAX_COMPANY_WORDS = 5;
// N26 and C6 are names. A run of digits, an address or the start of an IBAN belongs to one person.
const PRIVATE_WORD = /@|\d.*\d.*\d|^\P{L}*\d+\P{L}*$|^[a-z]{2}\d{2}$/iu;

/** What may leave for the web search: a company's name, without the numbers and references someone said with it. */
export function companyName(said: string): string | null {
    const words = said.split(/[\s#*:_/-]+/u).filter((word) => word !== "" && !PRIVATE_WORD.test(word));
    return words.length === 0 || words.length > MAX_COMPANY_WORDS ? null : words.join(" ");
}

/** Where the shared answer for a company is kept, or null for a name nothing could be looked up by. */
export function accountKeys(company: string, scope: string): readonly [string, ...string[]] | null {
    if ([...company].length > MAX_NAME_LENGTH || !isMatchableKey(merchantKey(company))) {
        return null;
    }
    const [key, ...rest] = knowledgeKeys(company, scope).filter(isKnowledgeKey);
    return key === undefined ? null : [key, ...rest];
}
