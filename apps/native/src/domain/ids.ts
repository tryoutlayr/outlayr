import * as Context from "effect/Context";
import * as Fiber from "effect/Fiber";

/** Set around a write that another device may repeat, so the rows it adds take the same ids there. */
export const RowIds = Context.Reference<((slot: string) => string) | null>("outlayr/domain/ids/RowIds", {
    defaultValue: () => null,
});

/** `slot` names what the id is for, usually its table. Never rename one: saves already made hold ids built from it. */
export function newId(slot?: string): string {
    const derived = slot === undefined ? null : Fiber.getCurrent()?.getRef(RowIds);
    if (slot !== undefined && derived) {
        return derived(slot);
    }
    // SAFETY: Hermes has no `crypto` in its lib types; the next line checks the asserted shape before calling it.
    const webCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (webCrypto?.randomUUID) {
        return webCrypto.randomUUID();
    }
    // The lazy `require` keeps a top-level native import out, so the data layer still loads under the node test runner.
    // SAFETY: `require` is untyped and the asserted type is the same module's.
    const expoCrypto = require("expo-crypto") as typeof import("expo-crypto");
    return expoCrypto.randomUUID();
}
