import { requireNativeModule, requireNativeView } from "expo";
import type { EventSubscription } from "expo";
import { useSyncExternalStore } from "react";
import type { ViewProps } from "react-native";

interface CoverState {
    /** The lock is on, and this phone can answer it. Off, the cover never shows. */
    armed: boolean;
    background: string;
    dark: boolean;
    /** The leave the page is open for. An older one does not take the cover down. */
    openFor: number | null;
}

/**
 * Native code puts the cover up as the app leaves, and only it knows when that was: JavaScript may be frozen. Each
 * time that needs an unlock gets a number, a leave, and the page opens for one leave only.
 */
interface PrivacyCoverModule {
    addListener: (event: "onLeave", listener: () => void) => EventSubscription;
    leave: () => number;
    /** The phone said no: Ori shakes her head once. */
    refuse: () => void;
    update: (state: CoverState) => void;
    /** Android only, used by `app-handoff.ts`. */
    announceTrip?: () => void;
    startTrip?: () => void;
    endTrip?: () => void;
    /** Android only, used by `app-lock.android.ts`: false while the phone's own unlock prompt is up. */
    hasFocus?: () => Promise<boolean>;
}

export const privacyCover = requireNativeModule<PrivacyCoverModule>("PrivacyCover");

/** Shows its children above every other window of the app. */
export const PrivacyLock = requireNativeView<ViewProps>("PrivacyCover");

export const currentLeave = (): number => privacyCover.leave();

// Changes with the event, not before it: asked for an unlock earlier, Android would cancel it as the app leaves.
let heardLeave = currentLeave();
privacyCover.addListener("onLeave", () => {
    heardLeave = currentLeave();
});

function subscribe(listener: () => void): () => void {
    const subscription = privacyCover.addListener("onLeave", listener);
    return () => {
        subscription.remove();
    };
}

/** The app lock asks again whenever this changes. */
export function useLeave(): number {
    return useSyncExternalStore(subscribe, () => heardLeave);
}
