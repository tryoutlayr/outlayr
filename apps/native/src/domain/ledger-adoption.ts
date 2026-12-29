export type LocalLedger = "empty" | "populated";

// Its own value so no call site mistakes a build with no sync engine for `empty` and wipes a ledger over it.
export type RemoteLedger = "empty" | "populated" | "unknown";

export type AdoptionChoice = "merge" | "keep-local" | "keep-account" | "start-empty";

/** `anothers` is the ledger of another account over an empty one. In `both`, this account has entries too. */
export const ADOPTION_CHOICES = {
    anothers: ["merge", "start-empty"],
    both: ["merge", "keep-local", "keep-account"],
    "both-anothers": ["merge", "keep-local", "keep-account"],
} as const satisfies Record<string, readonly AdoptionChoice[]>;

export type AdoptionQuestion = keyof typeof ADOPTION_CHOICES;

export const isAdoptionQuestion = (value: unknown): value is AdoptionQuestion =>
    typeof value === "string" && Object.hasOwn(ADOPTION_CHOICES, value);

export type AdoptionPlan = "fresh" | "adopt" | "replace" | "defer" | AdoptionQuestion;

export interface AdoptionActions {
    pushLocal: boolean;
    wipeAccount: boolean;
    wipeLocal: boolean;
}

/** Turns sync on and queues this phone's ledger: the path the Settings switch and a free-sync opt-in share. */
export const RESUME_ADOPTION: AdoptionActions = { pushLocal: true, wipeAccount: false, wipeLocal: false };

// `docs/internals/convex-sync.md` §1: both-populated asks, since merging double-counts and wiping destroys, and so does
// a ledger of another account, which goes up as this one's only if the person says so.
export function adoptionPlan(local: LocalLedger, remote: RemoteLedger, anothers: boolean): AdoptionPlan {
    if (remote === "unknown") {
        return "defer";
    }
    if (local === "empty") {
        return remote === "empty" ? "fresh" : "replace";
    }
    if (anothers) {
        return remote === "empty" ? "anothers" : "both-anothers";
    }
    return remote === "empty" ? "adopt" : "both";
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
        case "anothers":
        case "both":
        case "both-anothers":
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
        case "merge":
        case "start-empty": {
            return RESUME_ADOPTION;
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

export function isDestructiveChoice(choice: AdoptionChoice): choice is Exclude<AdoptionChoice, "merge"> {
    return choice !== "merge";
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
