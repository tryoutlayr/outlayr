export type LocalLedger = "empty" | "populated";

// Its own value so no call site mistakes a build with no sync engine for `empty` and wipes a ledger over it.
export type RemoteLedger = "empty" | "populated" | "unknown";

export type AdoptionPlan = "fresh" | "adopt" | "replace" | "ask" | "defer";

export const ADOPTION_CHOICES = ["merge", "keep-local", "keep-account"] as const;

export type AdoptionChoice = (typeof ADOPTION_CHOICES)[number];

export interface AdoptionActions {
    pushLocal: boolean;
    wipeAccount: boolean;
    wipeLocal: boolean;
}

/** Turns sync on and queues this phone's ledger: the path the Settings switch and a free-sync opt-in share. */
export const RESUME_ADOPTION: AdoptionActions = { pushLocal: true, wipeAccount: false, wipeLocal: false };

// `docs/internals/convex-sync.md` §1: only both-populated asks, since merging double-counts and wiping destroys.
export function adoptionPlan(local: LocalLedger, remote: RemoteLedger): AdoptionPlan {
    if (remote === "unknown") {
        return "defer";
    }
    if (local === "empty") {
        return remote === "empty" ? "fresh" : "replace";
    }
    return remote === "empty" ? "adopt" : "ask";
}

export function adoptionActions(plan: AdoptionPlan): AdoptionActions | null {
    switch (plan) {
        case "fresh": {
            return { pushLocal: false, wipeAccount: false, wipeLocal: false };
        }
        case "adopt": {
            return { pushLocal: true, wipeAccount: false, wipeLocal: false };
        }
        case "replace": {
            return { pushLocal: false, wipeAccount: false, wipeLocal: true };
        }
        case "ask":
        case "defer": {
            return null;
        }
        default: {
            const unhandled: never = plan;
            throw new Error(`Unhandled adoption plan: ${String(unhandled)}`);
        }
    }
}

export function choiceActions(choice: AdoptionChoice): AdoptionActions {
    switch (choice) {
        case "merge": {
            return { pushLocal: true, wipeAccount: false, wipeLocal: false };
        }
        case "keep-local": {
            return { pushLocal: true, wipeAccount: true, wipeLocal: false };
        }
        case "keep-account": {
            return { pushLocal: false, wipeAccount: false, wipeLocal: true };
        }
        default: {
            const unhandled: never = choice;
            throw new Error(`Unhandled adoption choice: ${String(unhandled)}`);
        }
    }
}

export function isDestructiveChoice(choice: AdoptionChoice): boolean {
    const actions = choiceActions(choice);
    return actions.wipeLocal || actions.wipeAccount;
}

export interface FirstPullProbe {
    /** This ledger's marker names the signed-in account. */
    readonly adopted: boolean;
    /** A profile this phone made starts here, so nothing of it can be on its way. */
    readonly madeHere: boolean;
    readonly restoring: boolean;
    readonly signedIn: boolean;
    readonly syncEnabled: boolean;
    readonly syncedAt: number | null;
    /** A free account that has not said yes to syncing yet. */
    readonly waitingForOptIn: boolean;
}

/** Whether an empty ledger may only be empty because the account's rows have not arrived. */
export function firstPullPending(probe: FirstPullProbe): boolean {
    if (probe.madeHere) {
        return false;
    }
    if (probe.syncEnabled || probe.restoring) {
        return probe.syncedAt === null;
    }
    // Sync off by choice brings nothing. Off without one means adoption failed, and it retries.
    return probe.signedIn && !probe.adopted && !probe.waitingForOptIn;
}
