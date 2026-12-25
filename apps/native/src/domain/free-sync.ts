import { inOptInRegion } from "./analytics-consent";

export interface FreeSyncProbe {
    readonly accountId: string | null;
    /** The person's yes to syncing a free ledger, from `saidYesToFreeSync`. */
    readonly optedIn: boolean;
    readonly regionCode: string | null | undefined;
    /** A device already syncing said yes by turning sync on, which is what a lapsed Pro keeps. */
    readonly syncEnabled: boolean;
}

/**
 * Whether `freeSyncOptIn` holds this account's yes. Older builds stored "true" and cleared it on an account switch, so
 * on a ledger that finished adopting it can only be the adopted account's.
 */
export function saidYesToFreeSync(
    optIn: string | null,
    { accountId, adoptedAccount }: { readonly accountId: string | null; readonly adoptedAccount: string | null }
): boolean {
    return accountId !== null && (optIn === accountId || (optIn === "true" && adoptedAccount === accountId));
}

/** A confirmed-free account on an EEA or UK device with sync off that has not said yes yet: sync waits. */
export function freeSyncWaiting(probe: FreeSyncProbe & { readonly confirmedFree: boolean }): boolean {
    return (
        probe.accountId !== null &&
        probe.confirmedFree &&
        !probe.syncEnabled &&
        !probe.optedIn &&
        inOptInRegion(probe.regionCode)
    );
}

export interface FreeSyncSheetProbe extends FreeSyncProbe {
    /** The device's `freeSyncSheetSeen`, so the ask is made once. */
    readonly acknowledged: boolean;
    readonly confirmedFree: boolean;
}

export function freeSyncSheetDue(probe: FreeSyncSheetProbe): boolean {
    return !probe.acknowledged && freeSyncWaiting(probe);
}
