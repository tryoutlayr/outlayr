import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";

import type { Database } from "@/db/client";
import type { BrandPictures, CompanyBrands } from "@/domain/ori-plan";
import type { PlanStep } from "@/lib/cloud-ai";
import { findCompanyBrand } from "@/lib/company-brand";
import { cachedLogoUri, logoCacheKey, readCachedLogo } from "@/lib/logo-cache";

import { LOGO_RETRIES } from "./brand-logo";
import { fetchedLogosAtom, logoDomainsKey } from "./merchant-logos";

const SEPARATOR = "\n";

const NO_BRANDS: CompanyBrands = new Map();

const listed = (key: string) => (key === "" ? [] : key.split(SEPARATOR));

/**
 * The companies of one plan to look up, joined by `logoDomainsKey`, each one added as its answer comes. By plan, so the
 * next one asks again for what failed.
 */
export const companyBrandsAtom = Atom.family((db: Database) =>
    Atom.family((_plan: readonly PlanStep[]) =>
        Atom.family((companies: string) =>
            Atom.make(
                Stream.fromIterable(listed(companies)).pipe(
                    Stream.mapEffect(
                        (company) => Effect.map(findCompanyBrand(db, company), (brand) => [company, brand] as const),
                        { concurrency: "unbounded", unordered: true }
                    ),
                    Stream.scan(
                        () => NO_BRANDS,
                        (found, [company, brand]): CompanyBrands => new Map(found).set(company, brand)
                    )
                )
            ).pipe(Atom.withLabel("account-brands:companies"))
        )
    )
);

/**
 * The picture of one website. The rows listen to `fetchedLogosAtom`, which asks only once, so a download that failed or
 * was too slow is asked for again through it while the row is on screen. A website known to have no logo is not.
 */
const brandPictureAtom = Atom.family((domain: string) =>
    Atom.make(
        Effect.fnUntraced(function* picture(get: Atom.AtomContext) {
            const key = logoCacheKey(domain, domain);
            const fetched = fetchedLogosAtom(logoDomainsKey([domain]));
            get.mount(fetched);
            for (const wait of [...LOGO_RETRIES, null]) {
                yield* Effect.ignore(get.resultOnce(fetched, { suspendOnWaiting: true }));
                const uri = cachedLogoUri(key);
                if (uri !== null || wait === null || (yield* readCachedLogo(key)).kind === "miss") {
                    return uri;
                }
                yield* Effect.sleep(wait);
                get.refresh(fetched);
            }
            return null;
        })
    ).pipe(Atom.withLabel("account-brands:picture"))
);

export const brandPicturesAtom = Atom.family((domains: string) =>
    Atom.make(
        (get): BrandPictures =>
            new Map(
                listed(domains).map((domain) => {
                    const result = get(brandPictureAtom(domain));
                    return [domain, AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined];
                })
            )
    ).pipe(Atom.withLabel("account-brands:pictures"))
);
