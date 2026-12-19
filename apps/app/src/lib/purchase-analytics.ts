import type { Campaign } from "@outlayr/backend/confect/checkout";
import { OFFERS, offerPrice } from "@outlayr/money/pro-catalog";
import type { OfferId } from "@outlayr/money/pro-catalog";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { track } from "./launch-analytics";
import { PaywallTrigger } from "./paywall-trigger";

const PENDING_SALE = "outlayr:pending-purchase";

const SoldPeriod = Schema.Literals(["annual", "monthly"]);
const SoldTier = Schema.Literals(["pro", "pro_banking"]);

/** Where a web checkout started: a refused write names its cap, the rest name their surface. */
export const PurchaseTrigger = Schema.Union([
    PaywallTrigger,
    Schema.Literals(["monthly_recap", "pro_page", "settings"]),
]);
export type PurchaseTrigger = typeof PurchaseTrigger.Type;

// Native sends the same keys from the store's own price. `plan` predates `period` and stays for older insights.
export const PurchaseSale = Schema.Struct({
    currency: Schema.String,
    period: SoldPeriod,
    plan: SoldPeriod,
    price_local: Schema.Number,
    tier: SoldTier,
    trial_days: Schema.Number,
    trigger: PurchaseTrigger,
});
export type PurchaseSale = typeof PurchaseSale.Type;

export type PurchaseOutcome = "already_pro" | "failed" | "pro" | "unavailable" | "unpaid";

/** Stripe checkout sells no trial, and charges the price the server computes from the same country. */
export function purchaseSale(offer: OfferId, country: string | null, trigger: PurchaseTrigger): PurchaseSale {
    const { amount, currency } = offerPrice(country, offer, "web");
    const { period, tier } = OFFERS[offer];
    return { currency, period, plan: period, price_local: amount, tier, trial_days: 0, trigger };
}

const PendingSale = Schema.Struct({ sale: PurchaseSale, session: Schema.NullOr(Schema.String) });
const decodePending = Schema.decodeUnknownOption(Schema.fromJsonString(PendingSale));
const encodePending = Schema.encodeSync(Schema.fromJsonString(PendingSale));

const store = (pending: typeof PendingSale.Type) => {
    try {
        sessionStorage.setItem(PENDING_SALE, encodePending(pending));
    } catch {
        // Without storage the confirmation still lands; only its purchase_finished is lost.
    }
};

// Stripe's hosted page carries the session id that its return hands to the confirmation.
const SESSION_IN_URL = /\/(cs_[A-Za-z0-9_]+)/u;

// The Stripe redirect leaves the page, so the sale waits in this tab until its confirmation comes back.
export function startSale(sale: PurchaseSale, campaign?: Campaign & { from?: string }) {
    track({ event: "purchase_started", properties: { ...campaign, ...sale } });
    store({ sale, session: null });
}

/** Ties the pending sale to its checkout, so returning from an older, abandoned one cannot finish it. */
export function bindSale(checkoutUrl: string) {
    const session = SESSION_IN_URL.exec(checkoutUrl)?.[1] ?? null;
    const pending = Option.getOrNull(decodePending(readPending()));
    if (pending !== null && session !== null) {
        store({ ...pending, session });
    }
}

function readPending() {
    try {
        return sessionStorage.getItem(PENDING_SALE);
    } catch {
        return null;
    }
}

/** Reports the pending sale once; a confirmation reloaded later finds nothing and sends nothing. */
export function finishSale(outcome: PurchaseOutcome, session: string | null = null) {
    const pending = Option.getOrNull(decodePending(readPending()));
    if (pending === null || (pending.session !== null && pending.session !== session)) {
        return;
    }
    try {
        sessionStorage.removeItem(PENDING_SALE);
    } catch {
        return;
    }
    track({ event: "purchase_finished", properties: { ...pending.sale, outcome } });
}
