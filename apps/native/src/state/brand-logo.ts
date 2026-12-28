import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { accountsRepo, getAccountById } from "@/data/accounts-core";
import type { Database } from "@/db/client";
import type { Brand } from "@/domain/ori-brand";
import { fetchMerchantImage } from "@/lib/logo-fetch";
import { persistLogo } from "@/lib/persist-logo";

import { discardStoredPhoto } from "./entry-commands";

// A slow logo must not hold the save: the account is worth more than its picture.
const LOGO_WAIT = "4 seconds";

/** The logo Worker keeps looking after it gives up on a request, and asks to be left alone for 30 seconds when busy. */
export const LOGO_RETRIES = ["3 seconds", "10 seconds", "30 seconds"] as const;

const pickLogo = Effect.fn("BrandLogo.pick")(function* pickLogo(domain: string) {
    const outcome = yield* fetchMerchantImage({ domain, name: domain });
    return outcome.kind === "logo" ? yield* persistLogo(outcome.bytes, domain) : null;
});

/** The logo kept as an account's own. Null when there is none, or it does not come in time. */
export const pickLogoInTime = (domain: string) =>
    pickLogo(domain).pipe(
        Effect.timeoutOption(LOGO_WAIT),
        Effect.map(Option.getOrNull),
        Effect.orElseSucceed(() => null)
    );

export type BrandLogo = Effect.Success<ReturnType<typeof pickLogoInTime>>;

/** Puts the logo on an account saved without it. One deleted or given a look of its own since is left alone. */
export const dressAccount = Effect.fn("BrandLogo.dress")(function* dressAccount<E, R>(
    db: Database,
    id: string,
    findBrand: Effect.Effect<Brand | null, E, R>
) {
    const brand = yield* findBrand;
    if (brand === null) {
        return;
    }
    for (const wait of [...LOGO_RETRIES, null]) {
        const logo = yield* Effect.orElseSucceed(pickLogo(brand.domain), () => null);
        if (logo !== null) {
            const account = getAccountById(db, id);
            const isPlain =
                account !== null &&
                [account.customColor, account.emoji, account.icon, account.imageKey, account.imageUri].every(
                    (look) => look == null
                );
            yield* isPlain ? accountsRepo.update(db, id, logo) : Effect.sync(() => discardStoredPhoto(logo.imageUri));
            return;
        }
        if (wait !== null) {
            yield* Effect.sleep(wait);
        }
    }
});
