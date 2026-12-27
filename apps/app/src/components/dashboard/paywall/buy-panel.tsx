import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import type { Period, SoldTier } from "@outlayr/money/pro-catalog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLoaderData } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { toast } from "sonner";

import { SiteLink } from "@/components/site-link";
import { Button } from "@/components/ui/button";
import { RecoveryStatus, useRecovery } from "@/components/ui/recovery";
import type { RecoveryFailure } from "@/components/ui/recovery";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { limitsQuery, planQuery } from "@/lib/account-state";
import { purchaseMutationKey, usePurchaseBusy } from "@/lib/billing";
import { convexClient } from "@/lib/convex";
import { paywallPrices } from "@/lib/paywall-prices";
import { currentPaywall } from "@/lib/paywall-trigger";
import { isRecoveryError } from "@/lib/recovery";

import { SettingsSection } from "../settings/parts";
import { SETTING_FIELD_IDS } from "../settings/registry";
import { CompareTable } from "./compare-table";
import { offerOf, PeriodTiles, TierSwitch, TypingLine, useOfferCheckout } from "./pro-offer";

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

function BuyFooter({
    disabled,
    failure,
    onRestore,
    onRetry,
    restoreLabel,
    restoreMessage,
    restoring,
}: {
    disabled: boolean;
    failure: RecoveryFailure | null;
    onRestore: () => void;
    onRetry?: () => void;
    restoreLabel: ReactNode;
    restoreMessage: ReactNode;
    restoring: boolean;
}) {
    const copy = useIntlayer("paywall");
    return (
        <>
            <div className="border-app-rule flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t pt-3">
                <span className="flex flex-wrap items-center gap-2" data-setting-field={SETTING_FIELD_IDS.planRestore}>
                    <button
                        className="text-app-label text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs font-medium outline-none hover:underline focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
                        data-setting-control=""
                        disabled={disabled}
                        onClick={onRestore}
                        type="button"
                    >
                        {restoring ? copy.restoring : restoreLabel}
                    </button>
                    <RecoveryStatus failure={failure} onRetry={onRetry} provider="billing" />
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
        </>
    );
}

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
    const [tier, setTier] = useState<SoldTier>("pro");
    const [period, setPeriod] = useState<Period>("annual");
    const prices = paywallPrices(country, locale);
    const mode = { onTier: setTier, tier };
    // The refusal dialog opens over a capped write; the plan page has no open paywall.
    const buy = useOfferCheckout({ trigger: currentPaywall()?.trigger ?? "settings" }, { returnTo: "plan" });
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
    let ctaLabel: ReactNode = copy.ctaContinue({
        plan: tier === "pro_banking" ? copy.compare.header.banking.value : copy.compare.header.pro.value,
    });
    if (confirming) {
        ctaLabel = copy.confirmingPurchase;
    } else if (busy) {
        ctaLabel = copy.openingCheckout;
    }
    let ctaKey = `${period}-${tier}`;
    if (confirming) {
        ctaKey = "confirming";
    } else if (busy) {
        ctaKey = "busy";
    }
    if (loading) {
        return (
            <SettingsSection title={copy.title}>
                <div className="flex min-w-0 flex-col gap-4 pt-4" data-flow-group>
                    <div className="flex items-center justify-between gap-3">
                        <Skeleton className="h-5 w-16" />
                        <Skeleton className="h-4 w-24" />
                    </div>
                    <div className="flex flex-col">
                        {SKELETON_ROWS.map((row) => (
                            <div className="border-app-rule flex min-h-10 items-center gap-3 border-t" key={row}>
                                <Skeleton className="h-4 flex-1" />
                                <Skeleton className="h-4 w-10" />
                                <Skeleton className="h-4 w-14" />
                                <Skeleton className="h-4 w-14" />
                            </div>
                        ))}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Skeleton className="rounded-app-lg h-15" />
                        <Skeleton className="rounded-app-lg h-15" />
                    </div>
                    <Skeleton className="h-4 w-72 max-w-full" />
                    <Skeleton className="rounded-app-lg h-11 w-full" />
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
    return (
        <SettingsSection
            action={
                <span data-setting-control="">
                    <TierSwitch mode={mode} />
                </span>
            }
            title={copy.title}
        >
            <div className="flex min-w-0 flex-col gap-4 pt-4" data-flow-group>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h3 className="text-app-title font-semibold">
                        <SwapText swapKey={tier}>
                            {tier === "pro_banking" ? copy.compare.header.banking : copy.compare.header.pro}
                        </SwapText>
                    </h3>
                    <span className="text-app-muted text-app-caption">{copy.webPrices}</span>
                </div>
                <CompareTable mode="offer" tier={tier} />
                <PeriodTiles onPeriod={setPeriod} period={period} prices={prices} tier={tier} />
                <TypingLine />
                <p className="text-app-muted text-app-caption">
                    <SwapText className="w-full" swapKey={`${tier}-${period}`}>
                        {period === "monthly"
                            ? copy.renewsMonthly({ price: pickedPrice.monthly })
                            : copy.renewsYearly({ price: pickedPrice.annual })}
                    </SwapText>
                </p>
                <div className="flex min-w-0 flex-col gap-2.5" data-flow-group>
                    <Button
                        aria-busy={busy || confirming}
                        className="h-auto min-h-11 w-full py-2 whitespace-normal"
                        data-setting-control=""
                        disabled={purchaseBusy || buy.recovery.blocked}
                        onClick={buyNow}
                        size="lg"
                        type="button"
                        variant="default"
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
                <BuyFooter
                    disabled={purchaseBusy || restoreRecovery.blocked}
                    failure={restoreRecovery.failure}
                    onRestore={startRestore}
                    onRetry={purchaseBusy ? undefined : startRestore}
                    restoreLabel={restoreLabel}
                    restoreMessage={restoreMessage}
                    restoring={restoring}
                />
            </div>
        </SettingsSection>
    );
}
