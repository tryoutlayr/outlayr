import * as Schema from "effect/Schema";

import type { TranslationKey } from "@/i18n/catalog";
import type { PurchaseOutcome } from "@/lib/revenuecat-service";

interface PaywallNext {
    failure: TranslationKey | null;
    leave: boolean;
}

export const RestoreOutcome = Schema.Literals([
    "already_pro",
    "failed",
    "nothing_restored",
    "pending_sync",
    "restored",
]);
export type RestoreOutcome = typeof RestoreOutcome.Type;

export const ConfirmationOutcome = Schema.Literals(["confirmed", "failed", "pending_sync"]);
export type ConfirmationOutcome = typeof ConfirmationOutcome.Type;

export function restoreOutcomeOf(restored: boolean, mirrored: boolean, heldPro = false): RestoreOutcome {
    if (!mirrored) {
        return "pending_sync";
    }
    if (!restored) {
        return "nothing_restored";
    }
    return heldPro ? "already_pro" : "restored";
}

export function purchaseNext(outcome: typeof PurchaseOutcome.Type, mirrored: boolean): PaywallNext {
    if (!mirrored) {
        return { failure: "pro.syncPendingBody", leave: false };
    }
    if (outcome === "pro") {
        return { failure: null, leave: true };
    }
    return { failure: outcome === "unentitled" ? "pro.unentitledBody" : null, leave: false };
}

// An upgrade or add-on buyer held Pro before restoring, so finding Pro proves nothing; the screen
// turns to the owned state on its own once bank sync arrives.
export function restoreNext(restored: boolean, mirrored: boolean, heldPro = false): PaywallNext {
    if (!mirrored) {
        return { failure: "pro.restorePendingBody", leave: false };
    }
    if (heldPro) {
        return { failure: null, leave: false };
    }
    return restored ? { failure: null, leave: true } : { failure: "pro.nothingRestoredBody", leave: false };
}
