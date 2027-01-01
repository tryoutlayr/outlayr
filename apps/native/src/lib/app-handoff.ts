import * as Effect from "effect/Effect";
import { openBrowserAsync } from "expo-web-browser";
import type { WebBrowserResult } from "expo-web-browser";

import { privacyCover } from "@/lib/privacy-cover";

/**
 * Call right before sending the user out without awaiting the result. On Android that pauses the app like Home, and
 * this mark is how the app lock tells them apart (`Trips.kt` in `modules/privacy-cover`). iOS does not need it.
 */
export function expectHandoff(): void {
    privacyCover.announceTrip?.();
}

/**
 * Every leave while `trip` is pending counts, since a library pick leaves again for its crop screen. The mark clears
 * when `trip` settles, so a trip that never left cannot excuse the next Home press.
 */
export const duringHandoff = <A, E, R>(trip: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.acquireUseRelease(
        Effect.sync(() => privacyCover.startTrip?.()),
        () => trip,
        () => Effect.sync(() => privacyCover.endTrip?.())
    );

/** Announced first: on Android a Custom Tab is its own activity, and the call returns as soon as it opens. */
export function openInAppBrowser(url: string): Promise<WebBrowserResult> {
    expectHandoff();
    return openBrowserAsync(url);
}
