import type { TranslatableKey } from "@/i18n/catalog";

import type { PaywallTrigger } from "./paywall-trigger";
import { FREE_ACCOUNTS, FREE_BUDGETS, FREE_CURRENCIES, FREE_INSTALLMENT_APPS } from "./pro-limits";
import type { SyncLimit } from "./sync-limit";

export interface SyncPresentation {
    count?: number;
    detail: TranslatableKey;
    title: TranslatableKey;
}

export interface SyncLabel {
    count?: number;
    key:
        | "settings.sync.upToDate"
        | "settings.sync.never"
        | "settings.sync.pending"
        | "settings.sync.pendingOne"
        | "settings.sync.overLimit"
        | "settings.sync.signedOut"
        | "settings.sync.off";
}

export interface SyncHeadline {
    count?: number;
    key: TranslatableKey;
}

export interface SyncLabelProbe {
    enabled: boolean;
    heldByLimit: boolean;
    pending: number;
    signedOut: boolean;
    syncedAt: Date | null;
}

const LIMIT_DETAILS = {
    accounts: "settings.sync.overLimit.accounts",
    budgets: "settings.sync.overLimit.budgets",
    currencies: "settings.sync.overLimit.currencies",
    installmentApps: "settings.sync.overLimit.installmentApps",
    profiles: "settings.sync.overLimit.profiles",
} as const satisfies Record<SyncLimit, TranslatableKey>;

const LIMIT_COUNTS = {
    accounts: FREE_ACCOUNTS,
    budgets: FREE_BUDGETS,
    currencies: FREE_CURRENCIES,
    installmentApps: FREE_INSTALLMENT_APPS,
    // Profiles carry no count in their line.
    profiles: 0,
} as const satisfies Record<SyncLimit, number>;

const LIMIT_TRIGGERS = {
    accounts: "accounts",
    budgets: "budgets",
    currencies: "currencies",
    installmentApps: "installment_apps",
    profiles: "profiles",
} as const satisfies Record<SyncLimit, typeof PaywallTrigger.Type>;

export const syncLimitCount = (limit: SyncLimit): number => LIMIT_COUNTS[limit];

export const syncLimitDetail = (limit: SyncLimit): TranslatableKey => LIMIT_DETAILS[limit];

export const syncLimitTrigger = (limit: SyncLimit): typeof PaywallTrigger.Type => LIMIT_TRIGGERS[limit];

export type EffectiveCapabilityStatus =
    | { kind: "local" }
    | { kind: "unavailable" }
    | { kind: "accountRequired" }
    | { enableSync: true; kind: "syncOff" }
    | { kind: "active"; pending: number; syncedAt: Date | null };

export interface CapabilityStatusProbe {
    accountId: string | null;
    cloud: "configured" | "misconfigured" | "unconfigured";
    local: boolean;
    pending: number;
    syncEnabled: boolean;
    syncedAt: Date | null;
}

export function effectiveCapabilityStatus(probe: CapabilityStatusProbe): EffectiveCapabilityStatus {
    if (probe.local) {
        return { kind: "local" };
    }
    if (probe.cloud !== "configured") {
        return { kind: "unavailable" };
    }
    if (probe.accountId === null) {
        return { kind: "accountRequired" };
    }
    if (!probe.syncEnabled) {
        return { enableSync: true, kind: "syncOff" };
    }
    return { kind: "active", pending: probe.pending, syncedAt: probe.syncedAt };
}

// Signed out and a refused batch are the failures shown; any other stall shows as a pending count that stops falling.
export function syncStatusLabel({ enabled, heldByLimit, pending, signedOut, syncedAt }: SyncLabelProbe): SyncLabel {
    // With sync off the queue still fills, but nothing of it is on its way.
    if (!enabled) {
        return { key: "settings.sync.off" };
    }
    if (signedOut) {
        return { key: "settings.sync.signedOut" };
    }
    if (heldByLimit) {
        return { key: "settings.sync.overLimit" };
    }
    if (pending === 1) {
        return { key: "settings.sync.pendingOne" };
    }
    if (pending > 1) {
        return { count: pending, key: "settings.sync.pending" };
    }
    return syncedAt === null ? { key: "settings.sync.never" } : { key: "settings.sync.upToDate" };
}

export function syncPresentation(
    kind: EffectiveCapabilityStatus["kind"],
    probe: { enabled: boolean; limit: SyncLimit | null; signedOut: boolean }
): SyncPresentation {
    if (kind === "unavailable") {
        return { detail: "settings.account.unavailableDetail", title: "settings.account.unavailable" };
    }
    // A dead session outranks the account and the limit: signing in again is the only thing that unblocks it.
    if (probe.enabled && probe.signedOut) {
        return { detail: "settings.sync.sessionEndedDetail", title: "settings.sync.sessionEnded" };
    }
    if (kind === "accountRequired") {
        return { detail: "settings.sync.needsAccount", title: "settings.account.notSignedIn" };
    }
    if (probe.enabled && probe.limit !== null) {
        return {
            count: syncLimitCount(probe.limit),
            detail: syncLimitDetail(probe.limit),
            title: "settings.sync.overLimit",
        };
    }
    return probe.enabled
        ? { detail: "settings.sync.onDetail", title: "settings.sync.on" }
        : { detail: "settings.sync.offDetail", title: "settings.sync.off" };
}

/** The page's title. `everythingSynced` covers what the pending count leaves out: pulls, photos, joining an account. */
export function syncHeadline(
    { title }: SyncPresentation,
    { everythingSynced, ...probe }: SyncLabelProbe & { everythingSynced: boolean }
): SyncHeadline {
    if (title !== "settings.sync.on") {
        return { key: title };
    }
    const label = syncStatusLabel(probe);
    return label.key === "settings.sync.upToDate" && !everythingSynced ? { key: title } : label;
}

export function ownsSyncSwitch(kind: EffectiveCapabilityStatus["kind"], adoptionStatus: string): boolean {
    return adoptionStatus === "settled" && (kind === "active" || kind === "syncOff");
}
