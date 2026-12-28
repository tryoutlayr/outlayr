import { institutionNames, resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { merchantKey } from "@outlayr/money/merchant-key";

import { boundedLevenshtein } from "./edit-distance";

/** The company an account is with. Saved only as its logo. */
export interface Brand {
    domain: string;
    name: string;
}

/** Without the ones the list never reads alone, like Alma or Zip: those are common words. */
const BRANDS = institutionNames.filter(({ key }) => resolveInstitutionDomain(key) !== null);

const compact = (name: string) => merchantKey(name).replaceAll(" ", "");

const HARD_C = /qu(?=[ei])|q|c(?![eih])/gu;

/** As it sounds in Spanish, b as v and k as a hard c or qu: a phone writes "Velo" for Belo, "Taquenos" for Takenos. */
const heard = (name: string) => compact(name).replaceAll("v", "b").replaceAll(HARD_C, "k");

const LONG_NAME = 8;
const SHORT_NAME = 5;

/** Letters that may be off. A short name one letter away is usually another word. */
function slack(length: number): number {
    if (length >= LONG_NAME) {
        return 2;
    }
    return length >= SHORT_NAME ? 1 : 0;
}

function nearest(name: string): Brand | null {
    const said = heard(name);
    let best: { brand: Brand; off: number } | null = null;
    for (const { domain, label } of BRANDS) {
        const called = heard(label);
        const allowed = slack(Math.min(said.length, called.length));
        const off = boundedLevenshtein(said, called, allowed);
        if (off <= allowed && (best === null || off < best.off)) {
            best = { brand: { domain, name: label }, off };
        }
    }
    return best?.brand ?? null;
}

function listed(name: string): Brand | null {
    const said = compact(name);
    const domain =
        resolveInstitutionDomain(merchantKey(name)) ?? BRANDS.find(({ label }) => compact(label) === said)?.domain;
    const entry = institutionNames.find((candidate) => candidate.domain === domain);
    return entry === undefined ? null : { domain: entry.domain, name: entry.label };
}

/** Its words in a row, however they were joined. Letters inside a word do not count: "Savings" is not with ING. */
function names(name: string, brand: string): boolean {
    const words = merchantKey(name).split(" ");
    return words.some((_, from) => {
        let joined = "";
        return words.slice(from).some((word) => {
            joined += word;
            return joined === brand;
        });
    });
}

/** `sure` is worn as it is. `maybe` only sounds like it, so it is asked: the wrong logo is worse than none. */
export type HeardBrand = { maybe: Brand | null; sure: null } | { maybe: null; sure: Brand };

export function brandOf(name: string, guess: Brand | undefined): HeardBrand {
    const said = compact(name);
    if (said === "") {
        return { maybe: null, sure: null };
    }
    const own = listed(name);
    if (own !== null) {
        return { maybe: null, sure: own };
    }
    const guessed = guess === undefined ? "" : compact(guess.name);
    if (guess !== undefined && guessed !== "" && names(name, guessed)) {
        // One on the list that the list did not read there is another word, as in Belo Horizonte.
        const isWord = said !== guessed && institutionNames.some(({ domain }) => domain === guess.domain);
        return isWord ? { maybe: null, sure: null } : { maybe: null, sure: guess };
    }
    return { maybe: nearest(name) ?? guess ?? null, sure: null };
}

/** The way the company writes it, when that is all that differs from what was said. */
export const styledAs = (name: string, { name: brand }: Brand) => (compact(name) === compact(brand) ? brand : name);
