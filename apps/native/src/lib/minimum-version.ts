import { MinimumAppVersion } from "@outlayr/backend/confect/appVersion";
import { api } from "@outlayr/backend/convex/_generated/api";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";
import { nativeApplicationVersion } from "expo-application";
import { Platform } from "react-native";

import { isBelowVersion } from "@/domain/app-version";

import { cloudRuntime } from "./cloud-runtime";

const decodeMinimum = Schema.decodeUnknownOption(MinimumAppVersion);

function storePlatform(): "ios" | "android" | null {
    return Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : null;
}

export const requiredVersionAtom = Atom.make((get): { current: string; minimum: string } | null => {
    if (__DEV__) {
        return null;
    }
    const platform = storePlatform();
    // The binary's own version: an OTA manifest can carry another, and an old binary must not escape through one.
    const current = nativeApplicationVersion;
    if (cloudRuntime === null || platform === null || current === null) {
        return null;
    }
    const watch = cloudRuntime.convex.watchQuery(api.appVersion.minimum, {});
    const read = () => {
        try {
            const minimum = Option.getOrNull(decodeMinimum(watch.localQueryResult()));
            const floor = minimum?.[platform] ?? null;
            return floor !== null && isBelowVersion(current, floor) ? { current, minimum: floor } : null;
        } catch {
            return null;
        }
    };
    get.addFinalizer(watch.onUpdate(() => get.setSelf(read())));
    return read();
}).pipe(Atom.withLabel("app-version:required"));
