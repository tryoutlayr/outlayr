import { useAtomValue } from "@effect/atom-react/Hooks";
import type { Period, SoldTier } from "@outlayr/money/pro-catalog";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Platform } from "react-native";

import { useDatabase } from "@/contexts/local-data-context";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { bankLinkRegion } from "@/domain/linked-banks";
import { paywallTriggerOf } from "@/domain/paywall-trigger";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import type { Plan, Plans } from "@/domain/pro-plans";
import { readErrorLink, storeErrorCodesOf } from "@/domain/store-error";
import { proSellable } from "@/hooks/use-pro-locked";
import { useRegionCode } from "@/hooks/use-region-code";
import type { TranslationKey } from "@/i18n/catalog";
import { useAuthSession } from "@/lib/auth-session";
import { useOnUnmount, useWhen } from "@/lib/lifecycle";
import { paywallPlansAtom } from "@/lib/paywall-plans";
import { posthog } from "@/lib/posthog";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { trackPaywallImpression } from "@/lib/revenuecat";
import { SILENT } from "@/state/atom-command";
import { buyPlanCommand, confirmEntitlementCommand, restorePlanCommand } from "@/state/settings-flow-commands";
import { markProTutorialDueCommand } from "@/state/short-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { trackPaywallEvent } from "./analytics";
import type { PaywallViewProperties } from "./analytics";
import { cancelAskAvailable } from "./cancel-ask";
import type { CancelAskState, CancelReason } from "./cancel-ask";
import { purchaseNext, restoreNext, restoreOutcomeOf } from "./purchase-result";
import {
    buyableTiers,
    defaultSelection,
    entryModeOf,
    leadsWithBanking,
    paywallModeOf,
    pickPeriod,
    pickTier,
    saleStateOf,
    tiersOf,
} from "./sale-state";
import { usePaywallViewed } from "./use-paywall-viewed";
import { useProSetupStart } from "./use-pro-setup-start";

interface Toggled {
    readonly period: boolean;
    readonly tier: boolean;
}

const UNTOGGLED: Toggled = { period: false, tier: false };

function purchaseProperties(
    plan: Plan | null,
    trigger: typeof PaywallTrigger.Type,
    view: PaywallViewProperties,
    toggled: Toggled
) {
    return {
        country_code: view.country_code,
        default_selected_period: view.default_selected_period,
        default_selected_tier: view.default_selected_tier,
        eligible_for_banking: view.eligible_for_banking,
        offering_id: plan?.offer.presentedOfferingContext?.offeringIdentifier ?? null,
        currency: plan?.offer.product.currencyCode ?? null,
        period: plan?.period ?? null,
        period_toggled: toggled.period,
        price_local: plan?.offer.product.price ?? null,
        product_id: plan?.offer.product.identifier ?? null,
        tier: plan?.tier ?? null,
        tier_toggled: toggled.tier,
        trial_days: plan?.trial?.days ?? null,
        trigger,
    };
}

// All plans come from one offering, so any loaded plan names it.
const offeringIdOf = (plans: Plans | null) => {
    const first = plans?.pro[0] ?? plans?.pro_banking[0];
    return first?.offer.presentedOfferingContext?.offeringIdentifier ?? null;
};

const reportImpression = () => {
    Effect.runFork(
        trackPaywallImpression().pipe(
            Effect.catchTags({
                PurchasesError: (error) => Effect.logWarning("[outlayr] paywall impression failed", error),
            })
        )
    );
    return undefined;
};

export const DEVICE_STORE = Platform.OS === "ios" ? "APP_STORE" : "PLAY_STORE";

const subscriptionOf = (productId: string | null) => productId?.split(":")[0] ?? null;

// pro_banking: the purchase or restore included bank sync, so a bank can be linked next.
export type LeaveOutcome = "dismissed" | "pro" | "pro_banking";

export interface PaywallFlowOptions {
    /** Replaces closing the route, for a paywall shown as a step instead of a modal. */
    onLeave?: (outcome: LeaveOutcome) => void;
    trigger?: typeof PaywallTrigger.Type;
    /** How many captures an auto-log paywall is holding back. */
    waiting?: number;
}

/** Plans, purchase, restore and the entitlement states the paywall renders. */
export function usePaywallFlow(options: PaywallFlowOptions = {}) {
    const db = useDatabase();
    const router = useRouter();
    const navigation = useNavigation();
    const entitlement = useRevenueCat();
    const startSetup = useProSetupStart();
    const markTutorialDue = useAtomAction(markProTutorialDueCommand, {}, SILENT);
    const isPro = entitlement.kind === "pro";
    const isMirrored = isPro && entitlement.mirrored;
    const term = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(entitlement.kind !== "unconfigured")),
        () => UNKNOWN_PRO_TERM
    );
    const { accountId, billingId } = useAuthSession();
    const { trigger: triggerParam } = useLocalSearchParams<{ trigger?: string }>();
    const trigger = options.trigger ?? paywallTriggerOf(triggerParam);
    const [busy, setBusy] = useState<"buy" | "confirm" | "restore" | null>(null);
    const [attempt, setAttempt] = useState(0);
    const loaded = useAtomValue(paywallPlansAtom({ accountId: billingId, attempt }));
    const plans: Plans | null = AsyncResult.isSuccess(loaded) ? loaded.value : null;
    const failed = AsyncResult.isFailure(loaded);
    const loadError = AsyncResult.isFailure(loaded)
        ? Option.getOrNull(Option.map(readErrorLink(Cause.squash(loaded.cause)), storeErrorCodesOf))
        : null;
    const offer = paywallModeOf({
        banking: term.banking,
        held: term.plan,
        isPro,
        plans,
        sameStore: term.store === DEVICE_STORE,
    });
    // A bank feature opened the paywall, so that owner asked for the offer, not for a status page.
    const [offerOpen, setOfferOpen] = useState(trigger === "banks");
    const mode = entryModeOf(offer, isPro, offerOpen);
    const openOffer = () => {
        setOfferOpen(true);
    };
    const tiers = tiersOf(mode, plans);
    const buyable = buyableTiers(mode, plans);
    const [tierPick, setTierPick] = useState<SoldTier | null>(null);
    // Banks link only in the US and Canada, so there bank sync leads the sale. Onboarding keeps its own offer so
    // the onboarding-short-flow experiment is not changed underneath it.
    const region = useRegionCode();
    const eligibleForBanking = bankLinkRegion(region);
    const bankRegion = eligibleForBanking && trigger !== "onboarding";
    const leadsBanking = leadsWithBanking(trigger, bankRegion);
    const tier = pickTier(tierPick, buyable, leadsBanking);
    const choices = (tier === null || plans === null ? [] : plans[tier]).map((choice) =>
        mode === "buy" ? choice : { ...choice, trial: null }
    );
    const [periodPick, setPeriodPick] = useState<Period | null>(null);
    // A switch keeps the billing period the subscriber chose; a new buyer starts on yearly.
    const preferredPeriod = mode === "upgrade" ? (term.plan?.period ?? "annual") : "annual";
    const period = pickPeriod(periodPick, choices, preferredPeriod);
    const plan = choices.find((choice) => choice.period === period) ?? null;
    const [failure, setFailure] = useState<TranslationKey | null>(null);
    const defaults = defaultSelection({ leadsBanking, mode, plans, preferredPeriod });
    const offeringId = offeringIdOf(plans);
    const audience = { country_code: region?.toUpperCase() ?? null, eligible_for_banking: eligibleForBanking };
    const viewProperties: PaywallViewProperties = {
        ...audience,
        default_selected_period: defaults.period,
        default_selected_tier: defaults.tier,
        mode,
        offering_id: offeringId,
        trial_days: defaults.trialDays,
    };
    usePaywallViewed(trigger, options.waiting, viewProperties);
    const [toggled, setToggled] = useState(UNTOGGLED);
    const sale = useRef(purchaseProperties(null, trigger, viewProperties, UNTOGGLED));
    const heldAtRestore = useRef(false);
    const [cancelAsk, setCancelAsk] = useState<CancelAskState | null>(null);

    const retry = () => {
        setAttempt((count) => count + 1);
    };

    const selectTier = (next: SoldTier) => {
        if (!buyable.includes(next)) {
            return;
        }
        if (next !== tier) {
            setToggled((current) => ({ ...current, tier: true }));
            trackPaywallEvent("paywall_tier_toggled", {
                ...audience,
                from_tier: tier,
                offering_id: offeringId,
                period,
                to_tier: next,
                trigger,
            });
        }
        setTierPick(next);
    };

    const select = (next: Period) => {
        if (next !== period) {
            setToggled((current) => ({ ...current, period: true }));
            trackPaywallEvent("paywall_period_toggled", {
                country_code: audience.country_code,
                from_period: period,
                offering_id: offeringId,
                tier,
                to_period: next,
                trigger,
            });
        }
        setPeriodPick(next);
    };

    const leave = (outcome: LeaveOutcome = "dismissed") => {
        if (options.onLeave) {
            options.onLeave(outcome);
        } else if (navigation.isFocused()) {
            router.back();
        }
    };

    /** For a customer the store calls Pro whose account has not been told yet. */
    const confirmEntitlement = useAtomAction(
        confirmEntitlementCommand,
        {
            onFailure: () => {
                trackPaywallEvent("entitlement_confirmation_finished", { outcome: "failed", trigger });
            },
            onSettled: () => setBusy(null),
            onSuccess: (mirrored) => {
                trackPaywallEvent("entitlement_confirmation_finished", {
                    outcome: mirrored ? "confirmed" : "pending_sync",
                    trigger,
                });
                if (!mirrored) {
                    setFailure("pro.syncPendingBody");
                }
            },
        },
        SILENT
    );
    const buyPlan = useAtomAction(
        buyPlanCommand,
        {
            onFailure: () => {
                posthog?.capture("purchase_finished", { ...sale.current, outcome: "failed" });
                setFailure("pro.failedBody");
            },
            onSettled: () => setBusy(null),
            onSuccess: ({ mirrored, outcome }) => {
                posthog?.capture("purchase_finished", { ...sale.current, outcome });
                if (outcome === "pro") {
                    markTutorialDue(db);
                }
                if (outcome === "pro" && mode === "buy") {
                    startSetup();
                    setOfferOpen(false);
                }
                const next = purchaseNext(outcome, mirrored);
                if (next.failure !== null) {
                    setFailure(next.failure);
                } else if (outcome === "cancelled" && cancelAskAvailable()) {
                    setCancelAsk("asking");
                }
                // A new subscriber stays: the screen flips to the owned status page with the setup checklist.
                if (next.leave && !(mode === "buy" && options.onLeave === undefined)) {
                    leave(sale.current.tier === null || sale.current.tier === "pro" ? "pro" : "pro_banking");
                }
            },
        },
        SILENT
    );
    const restorePlan = useAtomAction(
        restorePlanCommand,
        {
            onFailure: () => {
                trackPaywallEvent("restore_finished", { outcome: "failed", trigger });
                setFailure("pro.restoreFailedBody");
            },
            onSettled: () => setBusy(null),
            onSuccess: ({ mirrored, restored }) => {
                trackPaywallEvent("restore_finished", {
                    outcome: restoreOutcomeOf(restored, mirrored, heldAtRestore.current),
                    trigger,
                });
                const next = restoreNext(restored, mirrored, heldAtRestore.current);
                if (next.failure !== null) {
                    setFailure(next.failure);
                }
                if (next.leave) {
                    leave(term.banking ? "pro_banking" : "pro");
                }
            },
        },
        SILENT
    );

    const confirm = () => {
        setBusy("confirm");
        setFailure(null);
        confirmEntitlement(billingId);
    };

    // A build without a backend cannot deliver Pro, so it takes no money for it.
    const noCloud = !proSellable();

    const buy = () => {
        if (plan === null) {
            return;
        }
        setBusy("buy");
        setFailure(null);
        setCancelAsk(null);
        sale.current = purchaseProperties(plan, trigger, viewProperties, toggled);
        posthog?.capture("purchase_started", sale.current);
        const replaces = mode === "upgrade" ? subscriptionOf(term.productId) : null;
        buyPlan({
            accountId,
            billingId,
            offer: plan.offer,
            option: plan.trial?.option ?? null,
            replaces,
        });
    };

    const answerCancel = (reason: typeof CancelReason.Type) => {
        posthog?.capture("purchase_cancel_reason", { ...sale.current, reason });
        setCancelAsk("answered");
    };

    const skipCancel = () => {
        setCancelAsk(null);
    };

    const restore = () => {
        // Restoring a Pro the owner already has proves nothing about Banking, so they stay on the screen.
        heldAtRestore.current = isPro;
        setBusy("restore");
        setFailure(null);
        restorePlan({ accountId, billingId });
    };

    const saleState = saleStateOf({ failed, mode, noCloud, plans });
    const canBuy = mode !== "pro" && !noCloud;
    // A guest made at checkout reloads the plans, which must not count the same presentation twice.
    const impressionReported = useRef(false);
    const offeringsFailedReported = useRef(false);
    useWhen(saleState === "ready", () => {
        if (!impressionReported.current) {
            impressionReported.current = true;
            trackPaywallEvent("paywall_offerings_ready", { ...viewProperties, trigger });
            reportImpression();
        }
        return undefined;
    });
    useWhen(saleState === "plans_failed", () => {
        if (!offeringsFailedReported.current) {
            offeringsFailedReported.current = true;
            trackPaywallEvent("paywall_offerings_failed", {
                plans_error_code: loadError?.plans_error_code ?? null,
                plans_error_name: loadError?.plans_error_name ?? null,
                plans_error_tag: loadError?.plans_error_tag ?? null,
                plans_store_code: loadError?.plans_store_code ?? null,
                trigger,
            });
        }
        return undefined;
    });

    useOnUnmount(() => {
        if (saleState !== "pro") {
            posthog?.capture("paywall_dismissed", {
                ...loadError,
                mode,
                offering_id: offeringId,
                sale_state: saleState,
                trigger,
            });
        }
    });

    return {
        bankRegion,
        banking: term.banking,
        bankingStatus: term.bankingStatus,
        answerCancel,
        busy,
        buy,
        canBuy,
        cancelAsk,
        choices,
        confirm,
        empty: saleState === "plans_failed" || saleState === "no_plans",
        failure,
        /** The plan the owner holds; `plan` is the one picked in the sale. */
        held: term.plan,
        isMirrored,
        leave,
        manageUrl: term.manageUrl,
        mode,
        noCloud,
        // paywallModeOf assumes an offer until plans load; the row waits for them,
        // and after a failed load it opens the sale's own retry.
        offer: (plans !== null || failed) && offer === "upgrade" ? offer : null,
        openOffer,
        ownsLeave: options.onLeave !== undefined,
        period,
        plan,
        plans,
        restore,
        retry,
        select,
        selectTier,
        skipCancel,
        periodStart: term.periodStart,
        since: term.since,
        status: term.status,
        store: term.store,
        tier,
        tiers,
        trigger,
    };
}

export type PaywallFlow = ReturnType<typeof usePaywallFlow>;
