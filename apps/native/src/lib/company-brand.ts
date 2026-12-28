import { FoundBrand } from "@outlayr/backend/confect/accountBrand.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";

import { Meta } from "@/data/app-meta-core";
import { readRemoteEnrichment } from "@/data/settings-core";
import type { Database } from "@/db/client";
import type { Brand } from "@/domain/ori-brand";
import type { CompanyBrands } from "@/domain/ori-plan";
import { firstLocale } from "@/i18n/device-language";

import { aiConsentArgs, cloudAction, isCloudAuthenticated } from "./convex";

const decodeFound = Schema.decodeUnknownEffect(FoundBrand);

const answers = new Map<string, Brand | null>();
const running = new Map<string, Fiber.Fiber<Brand | null>>();

/** Everything looked up since the app opened, so the next sentence about the same account does not ask again. */
export const companyBrands: CompanyBrands = answers;

const ask = Effect.fn("CompanyBrand.ask")(
    function* ask(db: Database, company: string) {
        // Lets the caller file the fiber first, since this can end without ever waiting.
        yield* Effect.yieldNow;
        if (!isCloudAuthenticated() || !(yield* readRemoteEnrichment(db))) {
            return null;
        }
        const device = firstLocale();
        const reply = yield* cloudAction(api.accountBrand.find, {
            ...aiConsentArgs(),
            company,
            groundedLookup: yield* Meta.get(db, "groundedLookup"),
            locale: device?.languageTag?.trim() || undefined,
            regionCode: device?.regionCode?.trim() || undefined,
        });
        const { brand } = yield* decodeFound(reply);
        answers.set(company, brand);
        return brand;
    },
    // Offline, or a backend without this function. Not an answer, so the next plan asks again.
    Effect.catchCause((cause) => Effect.as(Effect.logWarning("[outlayr] could not look up a company", cause), null))
);

/**
 * Looks up the website of a company once, however many ask. It outlives the screen: an account saved before the answer
 * still gets its logo.
 */
export const findCompanyBrand = (db: Database, company: string): Effect.Effect<Brand | null> =>
    Effect.suspend(() => {
        const known = answers.get(company);
        if (known !== undefined) {
            return Effect.succeed(known);
        }
        const fiber =
            running.get(company) ??
            Effect.runFork(
                Effect.ensuring(
                    ask(db, company),
                    Effect.sync(() => running.delete(company))
                )
            );
        running.set(company, fiber);
        return Fiber.join(fiber);
    });
