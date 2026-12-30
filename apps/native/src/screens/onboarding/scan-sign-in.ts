import { useAiGate } from "@/hooks/use-ai-gate";
import type { authClient } from "@/lib/auth-client";
import { useProviderSignIn } from "@/lib/use-provider-sign-in";

export type EntryDoor = "scan" | "voice";
export type AuthClient = NonNullable<typeof authClient>;

// Module state, not React state: signing in remounts the app under the new account and drops the screen's state.
let entryAfterSignIn: EntryDoor | null = null;
let existingAfterSignIn = false;

export const holdEntryForSignIn = (door: EntryDoor | null) => {
    entryAfterSignIn = door;
};

export const entryHeldForSignIn = () => entryAfterSignIn;

export const holdExistingForSignIn = (held: boolean) => {
    existingAfterSignIn = held;
};

export const existingHeldForSignIn = () => existingAfterSignIn;

export function useEntrySignIn(client: AuthClient, onActivate?: (activate: () => void) => void) {
    return { restoring: useAiGate() === "restoring", signIn: useProviderSignIn(client, { onActivate }) };
}
