import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { QueryCtx } from "./_generated/services";
import spec from "./ledger.spec";
import { requireUserId } from "./lib/auth";
import { dieAsConvexError } from "./lib/convexError";
import { exchangeRatesFor } from "./lib/ledgerRates";

// This reads only the caller's personal ledger, which is free on every plan like sync.
const syncedUser = Effect.fn("Ledger.syncedUser")(
    function* syncedUser() {
        const ctx = yield* QueryCtx;
        return yield* requireUserId(ctx);
    },
    Effect.catchTags({ Unauthenticated: dieAsConvexError })
);

const exchangeRatesQuery = FunctionImpl.make(spec, "exchangeRates", () =>
    syncedUser().pipe(Effect.flatMap(exchangeRatesFor), Effect.orDie)
);

export default GroupImpl.make(spec).pipe(Layer.provide(exchangeRatesQuery), GroupImpl.finalize);
