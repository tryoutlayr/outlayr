import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { fetchMerchantImage } from "@/lib/logo-fetch";
import { persistLogo } from "@/lib/persist-logo";

// A slow logo must not hold the save: the account is worth more than its picture.
const LOGO_WAIT = "4 seconds";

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
