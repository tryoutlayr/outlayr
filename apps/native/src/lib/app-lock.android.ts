import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { authenticateAsync, cancelAuthenticate, getEnrolledLevelAsync, SecurityLevel } from "expo-local-authentication";
import type { LocalAuthenticationResult } from "expo-local-authentication";
import { Platform } from "react-native";

import { appStates, WatchAppState } from "@/lib/app-events";
import { duringHandoff } from "@/lib/app-handoff";
import type {
    lockIsEnforceable as iosLockIsEnforceable,
    requestUnlock as iosRequestUnlock,
    Unlock,
} from "@/lib/app-lock";
import { currentLeave, privacyCover } from "@/lib/privacy-cover";
import { untilActive } from "@/lib/until-active";

const UNANSWERED_AFTER_RETURN = Duration.seconds(1);

// A prompt that is still up can be answered. One that is gone without an answer never will be.
const promptGone = Effect.promise(async () => (await privacyCover.hasFocus?.()) ?? true).pipe(
    Effect.delay(UNANSWERED_AFTER_RETURN),
    Effect.repeat({ until: (gone) => gone })
);

// Before Android 11 the PIN is typed in another activity, so asking for it leaves Outlayr like Home does.
const PIN_LEAVES_APP = Platform.OS === "android" && Platform.Version < 30;

export const lockIsEnforceable: typeof iosLockIsEnforceable = Effect.fn("AppLock.lockIsEnforceable")(
    function* lockIsEnforceable() {
        return yield* Effect.tryPromise(() => getEnrolledLevelAsync()).pipe(
            Effect.map((level) => level !== SecurityLevel.NONE),
            Effect.catchTags({ UnknownError: () => Effect.succeed(false) })
        );
    }
);

export const requestUnlock: typeof iosRequestUnlock = Effect.fn("AppLock.requestUnlock")(function* requestUnlock(
    promptMessage: string
) {
    yield* untilActive();
    const leave = currentLeave();
    const watchAppState = yield* WatchAppState;
    const cancelWhenUnanswered = appStates(watchAppState, "active").pipe(
        Stream.mapEffect(
            () =>
                promptGone.pipe(
                    Effect.andThen(Effect.tryPromise(() => cancelAuthenticate())),
                    Effect.catchTags({ UnknownError: () => Effect.void })
                ),
            { concurrency: "unbounded" }
        ),
        Stream.runDrain
    );
    const answer = Effect.scoped(
        Effect.gen(function* authenticate() {
            yield* Effect.forkScoped(cancelWhenUnanswered);
            return yield* Effect.tryPromise(() =>
                authenticateAsync({ disableDeviceFallback: false, promptMessage })
            ).pipe(
                Effect.catchTags({
                    UnknownError: () => Effect.succeed<LocalAuthenticationResult>({ error: "unknown", success: false }),
                })
            );
        })
    );
    const result = yield* PIN_LEAVES_APP ? duringHandoff(answer) : answer;
    return { ...result, leave } satisfies Unlock;
});
