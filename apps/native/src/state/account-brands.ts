import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";

import type { Database } from "@/db/client";
import type { BrandPictures, CompanyBrands } from "@/domain/ori-plan";
import type { PlanStep } from "@/lib/cloud-ai";
import { findCompanyBrand } from "@/lib/company-brand";
import { cachedLogoUri, logoCacheKey } from "@/lib/logo-cache";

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

/** Undefined while a picture may still come: `fetchedLogosAtom` asks again for one that failed. */
export const brandPicturesAtom = Atom.family((domains: string) =>
    Atom.make(
        (get): BrandPictures =>
            new Map(
                listed(domains).map((domain) => {
                    const { waiting } = get(fetchedLogosAtom(logoDomainsKey([domain])));
                    return [domain, waiting ? undefined : cachedLogoUri(logoCacheKey(domain, domain))];
                })
            )
    ).pipe(Atom.withLabel("account-brands:pictures"))
);
