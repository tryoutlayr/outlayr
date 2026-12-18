import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { OFFERS } from "@outlayr/money/pro-catalog";
import type { Period, SoldTier } from "@outlayr/money/pro-catalog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLoaderData } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { toast } from "sonner";

import { SiteLink } from "@/components/site-link";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { RecoveryStatus, useRecovery } from "@/components/ui/recovery";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { limitsQuery, planQuery } from "@/lib/account-state";
import { purchaseMutationKey, usePurchaseBusy } from "@/lib/billing";
import { convexClient } from "@/lib/convex";
import { track } from "@/lib/launch-analytics";
import { paywallPrices } from "@/lib/paywall-prices";
import { isRecoveryError } from "@/lib/recovery";

import { SettingsSection } from "../settings/parts";
import { SETTING_FIELD_IDS } from "../settings/registry";
import { offerOf, useOfferCheckout } from "./pro-offer";

const SKELETON_ROWS = [0, 1, 2];

/** Tier, period, price and the Stripe handoff, shared by the plan page's Free state and the refusal dialog. */
export function BuyPanel({
    confirming = false,
    loading = false,
    onRestored,
}: {
    confirming?: boolean;
    loading?: boolean;
    onRestored?: () => void;
} = {}) {
    const copy = useIntlayer("paywall");
    const planCopy = useIntlayer("plan");
    const { locale } = useLocale();
    const { country } = useLoaderData({ from: "__root__" });
    const client = useQueryClient();
    const radioName = useId();
    const [tier, setTier] = useState<SoldTier>("pro");
    const [period, setPeriod] = useState<Period>("annual");
    const prices = paywallPrices(country, locale);
    const mode = { onTier: setTier, tier };
    const buy = useOfferCheckout(
        (offer) =>
            track({ event: "purchase_started", properties: { plan: OFFERS[offer].period, tier: OFFERS[offer].tier } }),
        { returnTo: "plan" }
    );
    const restoreRecovery = useRecovery();
    const restore = useMutation({
        mutationKey: purchaseMutationKey,
        mutationFn: () => convexClient().action(api.billing.restore, {}),
        onError: (error) => {
            restoreRecovery.fail(error);
        },
        onMutate: () => {
            restoreRecovery.clear();
        },
        onSuccess: async (answer) => {
            if (answer !== "restored") {
                return;
            }
            toast.success(planCopy.restored.value);
            await Promise.all([
                client.invalidateQueries({ queryKey: planQuery.queryKey }),
                client.invalidateQueries({ queryKey: limitsQuery.queryKey }),
            ]);
            onRestored?.();
        },
    });
    const restoring = restore.isPending;
    const restoreFailed = restore.data === "failed" || (restore.isError && !isRecoveryError(restore.error));
    const restoreLabel = restoreFailed ? copy.tryAgain : copy.restore;
    const unavailable = buy.data?.kind === "unavailable" || (buy.isError && !isRecoveryError(buy.error));
    const busy = buy.isPending || buy.data?.kind === "redirect";
    const purchaseBusy = usePurchaseBusy() || busy || confirming || restoring;
    const periodText = period === "annual" ? copy.perYear : copy.perMonth;
    let restoreMessage: ReactNode = null;
    if (restore.data === "nothing") {
        restoreMessage = planCopy.noPurchases;
    } else if (restoreFailed) {
        restoreMessage = copy.restoreFailed;
    }
    const buyNow = () => {
        const offer = offerOf(mode, period);
        if (offer && !purchaseBusy && !buy.recovery.limited) {
            buy.mutate(offer);
        }
    };
    const startRestore = () => {
        if (!purchaseBusy && !restoreRecovery.limited) {
            restore.mutate();
        }
    };
    const pickedPrice = tier === "pro_banking" ? prices.proBanking : prices.pro;
    const cta =
        period === "monthly"
            ? copy.ctaSubscribeMonth({ price: pickedPrice.monthly })
            : copy.ctaSubscribeYear({ price: pickedPrice.annual });
    if (loading) {
        return (
            <SettingsSection title={copy.title}>
                <div className="border-app-rule flex min-h-11 items-center gap-3 py-2">
                    <span className="text-app-body text-app-ink min-w-0 flex-1 font-medium">{copy.proName}</span>
                    <span className="text-app-muted text-app-label shrink-0">{copy.loadingPlans}</span>
                </div>
                <div className="flex flex-col gap-3 py-3">
                    {SKELETON_ROWS.map((row) => (
                        <div className="flex items-center gap-6" key={row}>
                            <Skeleton className="h-4 flex-1" />
                            <Skeleton className="h-4 w-20" />
                        </div>
                    ))}
                </div>
            </SettingsSection>
        );
    }
    if (unavailable) {
        return (
            <SettingsSection title={copy.title}>
                <div className="border-app-rule flex min-h-11 flex-wrap items-center gap-3 border-b py-2">
                    <HugeiconsIcon className="text-app-warn size-4 shrink-0" icon={AlertCircleIcon} />
                    <span className="text-app-body min-w-0 flex-1">{copy.plansUnavailable}</span>
                    <Button
                        data-setting-control=""
                        onClick={() => buy.reset()}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {copy.tryAgain}
                    </Button>
                </div>
            </SettingsSection>
        );
    }
    let ctaLabel: ReactNode = cta;
    let ctaKey = `${period}-${tier}`;
    if (confirming) {
        ctaLabel = copy.confirmingPurchase;
        ctaKey = "confirming";
    } else if (busy) {
        ctaLabel = copy.openingCheckout;
        ctaKey = "busy";
    }
    const tiers = [
        {
            desc: copy.heldSub,
            key: "pro" as const,
            title: copy.compare.header.pro,
        },
        {
            desc: planCopy.bankSync.addBody,
            key: "pro_banking" as const,
            title: copy.compare.header.banking,
        },
    ];
    return (
        <SettingsSection title={copy.title}>
            <div className="flex min-w-0 flex-col gap-3 pt-3">
                <ToggleGroup
                    variant="segmented"
                    aria-label={copy.periodsLabel.value}
                    className="w-full"
                    data-setting-control=""
                    onValueChange={(next) => {
                        const [value] = next;
                        if (value === "monthly" || value === "annual") {
                            setPeriod(value);
                        }
                    }}
                    value={[period]}
                >
                    <ToggleGroupItem className="h-8 max-sm:h-11" value="monthly">
                        {copy.plans.monthly}
                    </ToggleGroupItem>
                    <ToggleGroupItem className="h-8 max-sm:h-11" value="annual">
                        {copy.plans.annual}
                    </ToggleGroupItem>
                </ToggleGroup>
                <RadioGroup
                    aria-label={copy.plans.label.value}
                    className="gap-0"
                    onValueChange={(next) => {
                        if (next === "pro" || next === "pro_banking") {
                            setTier(next);
                        }
                    }}
                    value={tier}
                >
                    {tiers.map((row) => {
                        const id = `${radioName}-${row.key}`;
                        const rowPrice = row.key === "pro_banking" ? prices.proBanking : prices.pro;
                        const rowPriceText = period === "annual" ? rowPrice.annual : rowPrice.monthly;
                        return (
                            <div
                                className="border-app-rule flex items-start gap-3 border-b py-3 last:border-b-0"
                                key={row.key}
                            >
                                <RadioGroupItem
                                    aria-label={row.title.value}
                                    className="mt-0.5"
                                    id={id}
                                    value={row.key}
                                />
                                <label
                                    className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-start gap-x-3 gap-y-1"
                                    htmlFor={id}
                                >
                                    <span className="min-w-0 flex-1 basis-32">
                                        <span className="text-app-body text-app-ink block font-medium">
                                            {row.title}
                                        </span>
                                        <span className="text-app-muted text-app-label block leading-[1.45]">
                                            {row.desc}
                                        </span>
                                    </span>
                                    <span className="text-app-label ms-auto shrink-0 text-right whitespace-nowrap">
                                        <span className="font-mono tabular-nums">{rowPriceText}</span>{" "}
                                        <span className="text-app-muted">{periodText}</span>
                                    </span>
                                </label>
                            </div>
                        );
                    })}
                </RadioGroup>
                <div className="flex min-w-0 flex-col gap-2.5">
                    <Button
                        aria-busy={busy || confirming}
                        className="h-auto min-h-11 w-full py-2 whitespace-normal"
                        data-setting-control=""
                        disabled={purchaseBusy || buy.recovery.blocked}
                        onClick={buyNow}
                        size="lg"
                        type="button"
                    >
                        <SwapText swapKey={ctaKey}>{ctaLabel}</SwapText>
                    </Button>
                    <RecoveryStatus
                        failure={buy.recovery.failure}
                        onRetry={purchaseBusy ? undefined : buyNow}
                        provider="billing"
                    />
                    <p className="text-app-muted text-app-caption">{copy.checkoutBy}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <span
                        className="flex flex-wrap items-center gap-2"
                        data-setting-field={SETTING_FIELD_IDS.planRestore}
                    >
                        <button
                            className="text-app-label text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs font-medium outline-none hover:underline focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
                            data-setting-control=""
                            disabled={purchaseBusy || restoreRecovery.blocked}
                            onClick={startRestore}
                            type="button"
                        >
                            {restoring ? copy.restoring : restoreLabel}
                        </button>
                        <RecoveryStatus
                            failure={restoreRecovery.failure}
                            onRetry={purchaseBusy ? undefined : startRestore}
                            provider="billing"
                        />
                    </span>
                    <span className="text-app-muted text-app-label flex items-center gap-1.5">
                        <SiteLink className="hover:text-app-ink" to="/terms">
                            {copy.terms}
                        </SiteLink>
                        <span aria-hidden="true">·</span>
                        <SiteLink className="hover:text-app-ink" to="/privacy">
                            {copy.privacy}
                        </SiteLink>
                    </span>
                </div>
                {restoreMessage ? (
                    <output className="text-destructive text-app-label block">{restoreMessage}</output>
                ) : null}
            </div>
        </SettingsSection>
    );
}
