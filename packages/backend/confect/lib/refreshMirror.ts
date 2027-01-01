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

// Null when RevenueCat is set up but did not answer. Without a key there is nothing to ask and the mirror stands.
export const latestSubscriber = Effect.fn("RevenueCat.latestSubscriber")(function* latestSubscriber(userId: string) {
    if (Option.isNone(yield* revenueCatSecretKey)) {
        return { subscriber: null };
    }
    const subscriber = yield* storeSubscriber(userId);
    if (subscriber === null) {
        yield* Console.error(`[revenuecat] ${userId} was not re-mirrored`);
        return null;
    }
    return { subscriber: encodeSubscriber(subscriber) };
});

// False when RevenueCat is set up but did not answer, so the mirror may still be out of date.
export const refreshMirror = Effect.fn("RevenueCat.refreshMirror")(function* refreshMirror(userId: string) {
    const latest = yield* latestSubscriber(userId);
    if (latest === null) {
        return false;
    }
    if (latest.subscriber !== null) {
        const { runMutation } = yield* MutationRunner;
        yield* runMutation(refs.internal.revenuecat.mirrorSubscriber, {
            appUserId: userId,
            subscriber: latest.subscriber,
        });
    }
    return true;
});
