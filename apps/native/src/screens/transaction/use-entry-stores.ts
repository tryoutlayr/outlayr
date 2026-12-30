import { useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import type { OriCompany } from "@/components/ori/ori-chat-props";
import { getCategoryById } from "@/data/categories-core";
import { getTransactionById } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { reviewEntryIdentity } from "@/domain/import-review-identity";
import { resolveTransactionIdentity } from "@/domain/transaction-identity";
import { cachedLogoUri, logoCacheKey } from "@/lib/logo-cache";
import { fetchedLogosAtom, logoDomainsKey, NO_FETCHED_LOGOS } from "@/state/merchant-logos";

import type { OriDraftChange, SeenEntry } from "./use-ori-draft";

type Store = Extract<OriCompany, { kind: "store" }>;

const NO_LOOK = { customColor: null, emoji: null, icon: null, imageColor: null } as const;

function lookOf(db: Database, entry: SeenEntry): Omit<Store, "kind"> {
    const row = entry.kind === "saved" ? getTransactionById(db, entry.id) : null;
    const categoryId = entry.kind === "saved" ? (row?.categoryId ?? null) : entry.categoryId;
    const category =
        (entry.kind === "new" ? entry.pendingCategory : null) ??
        (categoryId === null ? null : getCategoryById(db, categoryId));
    return {
        identity: resolveTransactionIdentity({
            ...(row ?? NO_LOOK),
            categoryColor: category?.color ?? null,
            categoryEmoji: category?.emoji ?? null,
            categoryIcon: category?.icon ?? null,
        }),
        uri: row?.imageUri ?? null,
    };
}

const domainOf = (entry: SeenEntry | null) =>
    entry?.kind === "new" ? (reviewEntryIdentity(entry.merchant).domain ?? entry.domain) : null;

/** What the Log would show beside each expense and income, by the key of its change. A new one gets its logo here. */
export function useEntryStores(db: Database, changes: readonly OriDraftChange[]): ReadonlyMap<string, Store> {
    const domains = new Map(changes.flatMap(({ entry, key }) => [[key, domainOf(entry)] as const]));
    const result = useAtomValue(
        fetchedLogosAtom(logoDomainsKey([...domains.values()].flatMap((domain) => domain ?? [])))
    );
    const fetched = AsyncResult.isSuccess(result) ? result.value : NO_FETCHED_LOGOS;
    return new Map(
        changes.flatMap(({ entry, key }): [string, Store][] => {
            if (entry === null) {
                return [];
            }
            const domain = domains.get(key) ?? null;
            const logo = domain === null ? null : logoCacheKey(domain, domain);
            const { identity, uri } = lookOf(db, entry);
            return [
                [
                    key,
                    {
                        identity,
                        kind: "store",
                        uri: logo === null ? uri : (cachedLogoUri(logo) ?? fetched.get(logo) ?? null),
                    },
                ],
            ];
        })
    );
}
