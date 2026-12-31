import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";

import type { AccountUser } from "@/domain/account";
import { AccountLifecycleError } from "@/lib/account-lifecycle";
import type { AccountLifecycleAction } from "@/lib/account-lifecycle";

/** `device`: the account is gone, and erasing this device is what did not finish. */
export type AccountExitFailure = "delete" | "device" | "signOut";

export type AccountExit =
    | { action: AccountLifecycleAction; step: "running"; user: AccountUser }
    | { failure: AccountExitFailure; step: "failed" };

/**
 * Signing out or deleting the account, from the tap to the end. Not the page's own state: the app remounts the
 * moment the session goes, which is before the work is over.
 */
export const accountExitAtom = Atom.make<AccountExit | null>(null).pipe(Atom.keepAlive, Atom.withLabel("account:exit"));

export function accountExitFailure(action: AccountLifecycleAction, cause: Cause.Cause<unknown>): AccountExitFailure {
    if (action === "signOut") {
        return "signOut";
    }
    const error = Cause.squash(cause);
    return error instanceof AccountLifecycleError && error.stage === "resetDevice" ? "device" : "delete";
}
