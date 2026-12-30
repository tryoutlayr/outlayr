import { FoundBrand } from "@outlayr/backend/confect/accountBrand.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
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

/** As long as a conversation with Ori lasts. The server searches for a company once a day, so sooner is no use. */
const NOTHING_FOUND_MS = Duration.toMillis("1 hour");

const answers = new Map<string, Brand>();
const nothingUntil = new Map<string, number>();
const running = new Map<string, Fiber.Fiber<Brand | null>>();

/** Every brand found since the app opened, so the next sentence about the same account does not ask again. */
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
        const { answered, brand } = yield* decodeFound(reply);
        if (brand !== null) {
            answers.set(company, brand);
        } else if (answered) {
            nothingUntil.set(company, (yield* Clock.currentTimeMillis) + NOTHING_FOUND_MS);
        }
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
    Clock.currentTimeMillis.pipe(
        Effect.flatMap((now) => {
            const known = answers.get(company);
            if (known !== undefined || now < (nothingUntil.get(company) ?? 0)) {
                return Effect.succeed(known ?? null);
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
        })
    );
