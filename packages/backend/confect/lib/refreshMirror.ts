import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { MutationRunner } from "../_generated/services";
import { storeSubscriber } from "../revenuecat";
import revenuecatSpec from "../revenuecat.spec";
import { revenueCatSecretKey } from "./config";
import { refsTo } from "./refsTo";

const refs = refsTo({ revenuecat: revenuecatSpec });

const encodeSubscriber = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

// False when RevenueCat is set up but did not answer, so the mirror may still be out of date.
export const refreshMirror = Effect.fn("RevenueCat.refreshMirror")(function* refreshMirror(userId: string) {
    if (Option.isNone(yield* revenueCatSecretKey)) {
        return true;
    }
    const subscriber = yield* storeSubscriber(userId);
    if (subscriber === null) {
        yield* Console.error(`[revenuecat] ${userId} was not re-mirrored`);
        return false;
    }
    const { runMutation } = yield* MutationRunner;
    yield* runMutation(refs.internal.revenuecat.mirrorSubscriber, {
        appUserId: userId,
        subscriber: encodeSubscriber(subscriber),
    });
    return true;
});
