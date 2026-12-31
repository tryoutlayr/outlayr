import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import { apnsTarget } from "./apns-target";
import type { ApnsEnvironment } from "./apns-target";
import { captureDeviceLabel } from "./capture-lookup";
import type { CloudError } from "./cloud-error";
import { isCloudAccount } from "./convex";
import { pushRegistrationHeld } from "./push-gate";
import { sharedStore } from "./shared-store";

type Store = NonNullable<typeof sharedStore>;

/** Per install, not the ledger's sync id: a profile switch must not leave a second target behind. */
const apnsDeviceId = (): string | undefined => (Platform.OS === "ios" ? captureDeviceLabel() : undefined);

export interface PushTarget {
    deviceId: string;
    environment: ApnsEnvironment;
    token: string;
}

type Register = (target: PushTarget) => {
    address: string;
    setTarget: () => Effect.Effect<boolean, CloudError>;
};

export function createPushRegistration<E, Input = void>({
    addressKey,
    claimDevice,
    clearTarget,
    deviceKey,
    name,
    offKey,
    prepare,
}: {
    addressKey: string;
    claimDevice: (deviceId: string) => Effect.Effect<null, CloudError>;
    clearTarget: (deviceId: string) => Effect.Effect<null, CloudError>;
    deviceKey: string;
    name: "Budget" | "Review";
    // Alerts default on. The opt-out belongs to this install and outlives every ledger.
    offKey: string;
    prepare: (input: Input) => Effect.Effect<Register | "clear" | null, E>;
}) {
    // Opt-out and sign-out bump it, so a registration still waiting on APNs can't land after them.
    let removals = 0;

    const removalCount = (): number => removals;

    const alertsOn = (): boolean => sharedStore === null || sharedStore.get(offKey) === null;

    const watchers = new Set<() => void>();
    const watchAlerts = (notify: () => void) => {
        watchers.add(notify);
        return () => {
            watchers.delete(notify);
        };
    };
    const useAlertsOn = (): boolean => useSyncExternalStore(watchAlerts, alertsOn);

    const setAlerts = (on: boolean): void => {
        if (sharedStore === null) {
            return;
        }
        if (on) {
            sharedStore.remove(offKey);
        } else {
            removals += 1;
            sharedStore.set(offKey, "1");
        }
        for (const notify of watchers) {
            notify();
        }
    };

    const registeredElsewhere = (store: Store, address: string, deviceId: string) =>
        store.get(addressKey) !== address || store.get(deviceKey) !== deviceId;

    const clearRegistered = Effect.fn(`${name}Push.clearRegistered`)(function* clearRegistered(store: Store) {
        const deviceId = store.get(deviceKey);
        if (deviceId !== null) {
            yield* clearTarget(deviceId);
        }
        store.remove(addressKey);
        store.remove(deviceKey);
    });

    // Once per session: the last account's sign-out clear may never have reached the server, leaving its row here.
    let claimed = false;

    // One pass at a time: an older pass's undo clear would otherwise land after a newer pass's set for this install.
    const syncs = Semaphore.makeUnsafe(1);

    const sync = Effect.fn(`${name}Push.sync`)(
        function* sync(input: Input) {
            const started = removals;
            const deviceId = apnsDeviceId();
            if (sharedStore === null || deviceId === undefined || pushRegistrationHeld()) {
                return;
            }
            const store = sharedStore;
            if (!isCloudAccount()) {
                claimed = false;
                yield* clearRegistered(store);
                return;
            }
            if (!claimed) {
                yield* claimDevice(deviceId);
                // A claim made by the account now signing out must not stand in for the next account's.
                if (removals !== started) {
                    return;
                }
                // No address means no live registration: an own row left by a failed sign-out or undo clear may remain.
                if (store.get(addressKey) === null) {
                    yield* clearTarget(deviceId);
                    if (removals !== started) {
                        return;
                    }
                }
                claimed = true;
            }
            if (!alertsOn()) {
                yield* clearRegistered(store);
                return;
            }
            // A top-level import starts token side effects in every suite that reaches this file.
            const notifications = yield* Effect.tryPromise(() => import("expo-notifications"));
            // Never prompts here: the background sync can't stand in front of the user, so it only clears.
            if (!(yield* Effect.tryPromise(() => notifications.getPermissionsAsync())).granted) {
                yield* clearRegistered(store);
                return;
            }
            const register = yield* prepare(input);
            if (register === null) {
                return;
            }
            if (register === "clear") {
                yield* clearRegistered(store);
                return;
            }
            const { environment, token } = yield* apnsTarget(() => notifications.getDevicePushTokenAsync());
            const { address, setTarget } = register({ deviceId, environment, token });
            if (!registeredElsewhere(store, address, deviceId) || removals !== started) {
                return;
            }
            if (yield* setTarget()) {
                // One client's mutations run in order, so this clear lands after the set it undoes.
                if (removals !== started) {
                    // The device key stays until the clear lands, so the next opt-out pass retries it.
                    store.remove(addressKey);
                    store.set(deviceKey, deviceId);
                    yield* clearTarget(deviceId);
                    store.remove(deviceKey);
                    return;
                }
                store.set(addressKey, address);
                store.set(deviceKey, deviceId);
            }
        },
        Effect.catchCause((cause) => Effect.logWarning(`[outlayr] ${name.toLowerCase()} push not synced`, cause)),
        syncs.withPermits(1)
    );

    /** Before sign-out, while the session can still clear the target server side. */
    const forget = Effect.fn(`${name}Push.forget`)(
        function* forget() {
            removals += 1;
            claimed = false;
            const store = sharedStore;
            if (store === null) {
                return;
            }
            const cached = store.get(deviceKey);
            // The keys go first so a later account on this phone registers again instead of inheriting the old target.
            store.remove(addressKey);
            store.remove(deviceKey);
            const installId = apnsDeviceId();
            for (const deviceId of new Set([cached, installId])) {
                if (deviceId) {
                    yield* clearTarget(deviceId);
                }
            }
        },
        Effect.catchCause((cause) =>
            Effect.logWarning(`[outlayr] ${name.toLowerCase()} push target not cleared`, cause)
        )
    );

    return { alertsOn, forget, removalCount, setAlerts, sync, useAlertsOn };
}
