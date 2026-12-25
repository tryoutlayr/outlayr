import { useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import type { ImportEntry } from "@/data/transfer-core";
import { reviewEntryIdentity } from "@/domain/import-review-identity";
import { cachedLogoUri, logoCacheKey } from "@/lib/logo-cache";
import { fetchedLogosAtom, logoDomainsKey, NO_FETCHED_LOGOS } from "@/state/merchant-logos";

export interface ReviewEnrichment {
    displayName: string;
    logoUri: string | null;
}

type ReviewLookup = Pick<ReadonlyMap<number, ReviewEnrichment>, "get">;

export function useReviewEnrichment(entries: readonly ImportEntry[]): ReviewLookup {
    const identities = entries.map((entry) => reviewEntryIdentity(entry.note));
    const domains = identities.flatMap((identity) => (identity.domain == null ? [] : [identity.domain]));
    const result = useAtomValue(fetchedLogosAtom(logoDomainsKey(domains)));
    const fetched = AsyncResult.isSuccess(result) ? result.value : NO_FETCHED_LOGOS;

    return {
        get(index) {
            const identity = identities[index];
            if (identity == null) {
                return undefined;
            }
            const { displayName, domain } = identity;
            if (domain == null) {
                return { displayName, logoUri: null };
            }
            // Files can be evicted or refreshed while the same import is on screen.
            const key = logoCacheKey(domain, domain);
            return { displayName, logoUri: cachedLogoUri(key) ?? fetched.get(key) ?? null };
        },
    };
}
