import type { Campaign } from "@outlayr/backend/confect/checkout";
import { installmentPlanSavedProperties, webTransactionSavedProperties } from "@outlayr/money/entry-analytics";
import type { InstallmentPlanSaved, WebTransactionSaved } from "@outlayr/money/entry-analytics";
import type { SoldPeriod, SoldTier } from "@outlayr/money/pro-catalog";
import { analyticsStarted, captureConsented, identify, resetIdentity } from "@outlayr/shared/analytics";

import type { CommitRow } from "./ledger-committer";
import type { LinkResult } from "./linked-banks";
import type { PaywallTrigger, PaywallVia } from "./paywall-trigger";
import type { PurchaseOutcome, PurchaseSale } from "./purchase-analytics";
import type { VoiceTakeProperties } from "./voice-entry";

export type SignInMethod = "apple" | "email" | "google";

type LaunchEvent =
    | {
          event: "bank_link_finished";
          properties: LinkResult & { relink: boolean };
      }
    | { event: "installment_plan_saved"; properties: InstallmentPlanSaved }
    | { event: "limit_hit"; properties: { limit: PaywallTrigger; via: PaywallVia } }
    | { event: "monthly_recap_dismissed"; properties: { month: string; via: "close" | "not_now" } }
    | {
          event: "monthly_recap_offer_tapped";
          properties: { month: string; offering_id: string | null; period: "annual"; product_id: string | null };
      }
    | { event: "monthly_recap_viewed"; properties: { month: string } }
    | {
          event: "paywall_viewed";
          properties?: Campaign & { from?: string; plan?: SoldPeriod; tier?: SoldTier };
      }
    | { event: "purchase_finished"; properties: PurchaseSale & { outcome: PurchaseOutcome } }
    | { event: "purchase_started"; properties: Campaign & PurchaseSale & { from?: string } }
    | { event: "signed_in"; properties: { method: string } }
    | { event: "transaction_saved"; properties: WebTransactionSaved }
    | { event: "voice_take_ended"; properties: VoiceTakeProperties };

/** Counts an entry edit that moved its installment plan too. */
export function trackPlanMove(rows: readonly CommitRow[]) {
    if (rows.some((row) => row.table === "installments")) {
        track({ event: "installment_plan_saved", properties: { mode: "edit", source: "entry" } });
    }
}

const PENDING = "outlayr:pending-sign-in";

let account: string | undefined;

export function track(launch: LaunchEvent) {
    const owner = account;
    if (owner === undefined) {
        return;
    }
    identify(owner);
    void analyticsStarted.then(() => {
        if (account !== owner) {
            return;
        }
        if (launch.event === "transaction_saved") {
            const properties = webTransactionSavedProperties(launch.properties);
            if (properties !== null) {
                captureConsented(launch.event, properties);
            }
            return;
        }
        if (launch.event === "installment_plan_saved") {
            const properties = installmentPlanSavedProperties(launch.properties);
            if (properties !== null) {
                captureConsented(launch.event, properties);
            }
            return;
        }
        captureConsented(launch.event, "properties" in launch ? launch.properties : undefined);
    });
}

function takePending() {
    try {
        const method = sessionStorage.getItem(PENDING);
        sessionStorage.removeItem(PENDING);
        return method;
    } catch {
        return null;
    }
}

export function rememberSignIn(method: SignInMethod) {
    try {
        sessionStorage.setItem(PENDING, method);
        return true;
    } catch {
        return false;
    }
}

export function followSession(id: string | undefined) {
    account = id;
    if (id === undefined) {
        takePending();
        resetIdentity();
        return;
    }
    const method = takePending();
    identify(id);
    if (method !== null) {
        track({ event: "signed_in", properties: { method } });
    }
}
