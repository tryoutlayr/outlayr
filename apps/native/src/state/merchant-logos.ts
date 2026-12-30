import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as HttpClient from "effect/http/HttpClient";
import * as Atom from "effect/reactivity/Atom";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { cachedLogoUri, logoCacheKey, readCachedLogo, staleLogo } from "@/lib/logo-cache";
import { fetchMerchantImage } from "@/lib/logo-fetch";
import { appRuntime } from "@/lib/runtime";

import { LOGO_RETRIES } from "./brand-logo";

const FETCH_BATCH = 4;
const DOMAIN_SEPARATOR = "\n";

export type FetchedLogos = ReadonlyMap<string, string | null>;

export const NO_FETCHED_LOGOS: FetchedLogos = new Map();

export function logoDomainsKey(domains: Iterable<string>): string {
    return [...new Set(domains)].sort().join(DOMAIN_SEPARATOR);
}

/** Shared by every list and row on screen, so many of them together still ask for a few logos at once. */
const requests = Semaphore.makeUnsafe(FETCH_BATCH);

const isAnswered = (key: string) =>
    cachedLogoUri(key) === null
        ? Effect.map(readCachedLogo(key), ({ kind }) => kind !== "unknown")
        : Effect.succeed(true);

const askFor = (domain: string) =>
    requests
        .withPermit(fetchMerchantImage({ domain, name: domain }).pipe(Effect.exit, Effect.uninterruptible))
        .pipe(Effect.andThen(isAnswered(logoCacheKey(domain, domain))));

/**
 * Asks for each logo, then again after each wait for the ones that failed. A retry ends early when a few in a row fail,
 * so a long list without signal does not ask for all of it, and the next one starts with the stores it left out.
 */
const askForAll = (domains: readonly string[], [wait, ...waits]: readonly Duration.Input[], retrying = false) =>
    Stream.suspend((): Stream.Stream<string, never, HttpClient.HttpClient> => {
        const failed: string[] = [];
        const left: string[] = [];
        let failedInARow = 0;
        const round = Stream.fromIterable(domains).pipe(
            Stream.mapEffect(
                Effect.fnUntraced(function* ask(domain) {
                    if (retrying && failedInARow >= FETCH_BATCH) {
                        left.push(domain);
                    } else if (yield* askFor(domain)) {
                        failedInARow = 0;
                    } else {
                        failedInARow += 1;
                        failed.push(domain);
                    }
                    return logoCacheKey(domain, domain);
                }),
                { concurrency: FETCH_BATCH, unordered: true }
            )
        );
        const next = Stream.suspend(() => {
            const again = [...left, ...failed];
            return again.length === 0 || wait === undefined
                ? Stream.empty
                : Stream.fromEffectDrain(Effect.sleep(wait)).pipe(Stream.concat(askForAll(again, waits, true)));
        });
        return Stream.concat(round, next);
    });

/** Still `waiting` while it may ask again: a null until then is a logo that has not come, not a store without one. */
export const fetchedLogosAtom = Atom.family((domains: string) =>
    appRuntime
        .atom(
            Stream.suspend(() =>
                askForAll(
                    (domains === "" ? [] : domains.split(DOMAIN_SEPARATOR)).filter((domain) => {
                        const key = logoCacheKey(domain, domain);
                        return cachedLogoUri(key) === null || staleLogo(key) !== null;
                    }),
                    LOGO_RETRIES
                )
            ).pipe(
                Stream.scan(
                    () => NO_FETCHED_LOGOS,
                    (fetched, key) => {
                        const uri = cachedLogoUri(key);
                        // Compared by VALUE, not presence: a failed first attempt records null, and a presence check
                        // would refuse the later attempt that succeeds.
                        return fetched.get(key) === uri ? fetched : new Map(fetched).set(key, uri);
                    }
                ),
                // A retry that brings nothing must not draw the list again.
                Stream.changes
            )
        )
        .pipe(Atom.withLabel("merchant-logos:fetched"))
);
