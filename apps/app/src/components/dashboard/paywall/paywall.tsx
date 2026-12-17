import type { Campaign } from "@outlayr/backend/confect/checkout";
import { api } from "@outlayr/backend/convex/_generated/api";
import { wallNoon } from "@outlayr/money/ledger-zone";
import { OFFERS } from "@outlayr/money/pro-catalog";
import type { Period, SoldPeriod, SoldTier } from "@outlayr/money/pro-catalog";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { SUPPORT_EMAIL } from "@outlayr/shared/urls";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLoaderData, useLocation, useMatch } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { SkeletonBox } from "skullet/react";

import { AuthSplit } from "@/components/account/auth";
import { SessionEmail } from "@/components/brand-page";
import { PERSONAL_LOOK, ProfileTile } from "@/components/dashboard/profile/tile";
import { Row, SettingsCard } from "@/components/dashboard/settings/parts";
import { usePortal } from "@/components/dashboard/settings/plan-parts";
import { signOut } from "@/components/dashboard/shell/account-menu";
import { SiteLink } from "@/components/site-link";
import { LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { RecoveryMessage, RecoveryStatus, useQueryRecovery, useRecovery } from "@/components/ui/recovery";
import type { RecoveryFailure } from "@/components/ui/recovery";
import { CHECKOUT_CONFIRMED, confirmationOptions, HELD_STATES } from "@/lib/billing";
import { billingDate } from "@/lib/billing-date";
import { convexClient } from "@/lib/convex";
import { track } from "@/lib/launch-analytics";
import { heldViewOf } from "@/lib/paywall-held";
import { paywallPrices } from "@/lib/paywall-prices";
import { joinedLook, joinedProfileOf, useJoinedProfiles } from "@/lib/profile-sharing";
import { switchToProfile } from "@/lib/profile-switch";
import { isRecoveryError } from "@/lib/recovery";
import { cn } from "@/lib/utils";

import { CompareTable, PriceBlock } from "./compare-table";
import {
    KeepLine,
    Notice,
    OfferCard,
    OfferCta,
    OfferFooter,
    OfferLinks,
    OfferPeriods,
    PurchaseFailed,
    offerOf,
    useOfferCheckout,
} from "./pro-offer";
import type { ProOfferMode } from "./pro-offer";
import { ProWelcome } from "./pro-welcome";

type BillingPlan = NonNullable<ReturnType<typeof usePlan>["data"]>;

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

const usePlan = () =>
    useQuery({
        queryFn: () => convexClient().action(api.billing.plan, {}),
        queryKey: ["billing", "plan"],
        retry: false,
    });

const useExpiry = () => {
    const { locale } = useLocale();
    // The web app can deploy before the backend sends expiresDay, so the UTC day covers that window.
    return ({ expiresAtMs, expiresDay }: Pick<BillingPlan, "expiresAtMs" | "expiresDay">) =>
        expiresAtMs === null ? null : billingDate(expiresDay ? wallNoon(expiresDay) : expiresAtMs, locale, "UTC");
};

interface NoticeCopy {
    nothingRestored: ReactNode;
    plansUnavailable: ReactNode;
    restoreFailed: ReactNode;
}

function restoreNotice(outcome: string | undefined, failed: boolean, copy: NoticeCopy) {
    if (failed || outcome === "failed") {
        return copy.restoreFailed;
    }
    return outcome === "nothing" ? copy.nothingRestored : null;
}

function purchaseNotice(
    {
        buyError,
        buyKind,
        restoreMessage,
    }: { buyError: boolean; buyKind: string | undefined; restoreMessage: ReactNode },
    copy: NoticeCopy
) {
    if (restoreMessage) {
        return restoreMessage;
    }
    return buyError || buyKind === "unavailable" ? copy.plansUnavailable : null;
}

function buyNoticeOf(
    buy: { data: { kind: string } | undefined; error: Error | null; isError: boolean },
    restoreFailed: boolean,
    restoreMessage: ReactNode,
    copy: NoticeCopy
) {
    return purchaseNotice(
        {
            buyError: buy.isError && !isRecoveryError(buy.error),
            buyKind: buy.data?.kind,
            restoreMessage: restoreFailed ? null : restoreMessage,
        },
        copy
    );
}

function AccountActions() {
    const copy = useIntlayer("paywall");
    return (
        <div className="flex min-w-0 items-center gap-2 max-sm:w-full max-sm:justify-between">
            <SessionEmail />
            <Button onClick={signOut} variant="outline">
                {copy.signOut}
            </Button>
        </div>
    );
}

function GuestActions() {
    const copy = useIntlayer("paywall");
    return (
        <Button render={<SiteLink to="/" />} variant="outline">
            {copy.notNow}
        </Button>
    );
}

function formatPrice(price: NonNullable<BillingPlan["price"]>, locale: string) {
    return new Intl.NumberFormat(locale, { currency: price.currency, style: "currency" }).format(price.amount);
}

function PlanPending({
    disabledRestore,
    onRestore,
    recovery,
    restoreMessage,
    restoring,
}: {
    disabledRestore: boolean;
    onRestore: () => void;
    recovery: ReactNode;
    restoreMessage: ReactNode;
    restoring: boolean;
}) {
    const copy = useIntlayer("paywall");
    return (
        <OfferCard sub={copy.sub} title={copy.title}>
            {restoreMessage ? <Notice text={restoreMessage} /> : null}
            <output aria-live="polite" className="sr-only">
                {copy.loadingPlans}
            </output>
            <div className="mt-5 flex flex-col">
                {SKELETON_ROWS.map((row) => (
                    <div className="border-app-rule flex h-9 items-center gap-3 border-t" key={row}>
                        <SkeletonBox className="flex-1" height={10} radius="6px" />
                        <SkeletonBox height={10} radius="6px" width={48} />
                        <SkeletonBox height={10} radius="6px" width={64} />
                    </div>
                ))}
            </div>
            <KeepLine />
            <OfferFooter
                cta={
                    <OfferCta
                        disabled
                        mode={{ onTier: () => undefined, tier: "pro" }}
                        onClick={() => undefined}
                        period="annual"
                    />
                }
                disabledRestore={disabledRestore}
                onRestore={onRestore}
                recovery={recovery}
                restoring={restoring}
            />
        </OfferCard>
    );
}

function PlanUnbilled({
    disabledRestore,
    onRestore,
    recovery,
    restoreMessage,
    restoring,
}: {
    disabledRestore: boolean;
    onRestore: () => void;
    recovery: ReactNode;
    restoreMessage: ReactNode;
    restoring: boolean;
}) {
    const copy = useIntlayer("paywall");
    const planCopy = useIntlayer("plan");
    return (
        <OfferCard sub={copy.sub} title={copy.title}>
            <div className="mt-5">
                <Notice text={restoreMessage ?? planCopy.unbilled.footer} />
            </div>
            <Button className="mt-4 w-full" onClick={() => window.location.reload()} size="lg">
                {copy.tryAgain}
            </Button>
            <div className="border-app-rule mt-4 border-t pt-4">
                <OfferLinks
                    disabled={disabledRestore}
                    onRestore={onRestore}
                    recovery={recovery}
                    restoring={restoring}
                />
            </div>
        </OfferCard>
    );
}

interface PlanStale {
    at: number;
    error: Error;
    retry: () => void;
    retrying: boolean;
}

function FactCell({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="min-w-0 px-4 py-3">
            <p className="text-app-caption text-muted-foreground">{label}</p>
            <div className="text-app-label mt-0.5 font-medium">{children}</div>
        </div>
    );
}

function FactsStrip({ plan, unconfirmed }: { plan: BillingPlan; unconfirmed: boolean }) {
    const copy = useIntlayer("paywall");
    const planCopy = useIntlayer("plan");
    const { locale } = useLocale();
    const expiry = useExpiry();
    let renewLabel: ReactNode = copy.renews;
    if (plan.state === "trial") {
        renewLabel = planCopy.firstCharge;
    } else if (plan.state === "ends") {
        renewLabel = planCopy.proUntil;
    }
    const price = plan.price && !unconfirmed ? formatPrice(plan.price, locale) : null;
    const renews = unconfirmed ? null : expiry(plan);
    const cells: ReactNode[] = [
        <FactCell key="plan" label={copy.plans.label}>
            <span className="flex flex-wrap items-center gap-1.5">
                <span className="bg-app-tint size-1.5 shrink-0 rounded-full" />
                <span>{copy.proName}</span>
                <span className="text-app-caption text-muted-foreground">
                    {unconfirmed ? copy.notConfirmedBadge : copy.active}
                </span>
            </span>
        </FactCell>,
    ];
    if (price) {
        cells.push(
            <FactCell key="price" label={copy.price}>
                <span className="font-mono tabular-nums">{price}</span>
            </FactCell>
        );
    }
    if (renews) {
        cells.push(
            <FactCell key="renews" label={renewLabel}>
                <span className="font-mono tabular-nums">{renews}</span>
            </FactCell>
        );
    }
    return (
        <div className="border-app-rule rounded-app-lg divide-app-rule mt-5 grid grid-cols-1 divide-y border">
            {cells}
        </div>
    );
}

function LifetimePro({
    plan,
    stale,
    unconfirmedAtStart,
}: {
    plan: BillingPlan;
    stale: PlanStale | null;
    unconfirmedAtStart: boolean;
}) {
    const copy = useIntlayer("paywall");
    const { locale } = useLocale();
    const refreshRecovery = useRecovery();
    const refresh = useMutation({
        mutationFn: () => convexClient().action(api.billing.restore, {}),
        onError: (error) => {
            refreshRecovery.fail(error);
        },
        onMutate: () => refreshRecovery.clear(),
        onSuccess: (answer) => {
            if (answer === "restored") {
                window.location.assign("/?restore=confirmed");
            }
        },
    });
    const manageRecovery = useRecovery();
    const manage = useMutation({
        mutationFn: () => convexClient().action(api.billing.openPortal, {}),
        onError: (error) => {
            manageRecovery.fail(error);
        },
        onMutate: () => manageRecovery.clear(),
        onSuccess: (url) => {
            if (url) {
                window.location.assign(url);
            }
        },
    });
    const unconfirmed =
        refresh.isError ||
        (refresh.isSuccess && refresh.data !== "restored") ||
        (unconfirmedAtStart && !refresh.isSuccess);
    const units = { annual: copy.perYear, lifetime: copy.once, monthly: copy.perMo };
    const rows = [
        plan.plan ? ([copy.plans.label, copy.plans[plan.plan]] as const) : null,
        ...(unconfirmed
            ? ([
                  [copy.syncRow, copy.off],
                  [copy.aiRow, copy.off],
              ] as const)
            : []),
        !unconfirmed && plan.price
            ? ([
                  copy.price,
                  <span className="font-mono tabular-nums" key="price">
                      {formatPrice(plan.price, locale)} {plan.plan ? units[plan.plan] : null}
                  </span>,
              ] as const)
            : null,
    ].filter((row) => row !== null);
    return (
        <PaywallFrame
            actions={<SessionEmail />}
            card={
                <>
                    <OfferCard title={copy.proName}>
                        <p className="text-app-label mt-4 flex items-center gap-2 font-medium">
                            <span
                                aria-hidden
                                className={cn(
                                    "size-1.5 shrink-0 rounded-full",
                                    unconfirmed ? "bg-app-warn" : "bg-app-tint"
                                )}
                            />
                            {unconfirmed ? copy.notConfirmedBadge : copy.active}
                        </p>
                        <dl className="border-app-rule mt-5 border-t">
                            {rows.map(([label, value]) => (
                                <div
                                    className="border-app-rule flex min-h-11 items-center justify-between gap-4 border-b py-2"
                                    key={label.value}
                                >
                                    <dt className="text-app-label text-muted-foreground">{label}</dt>
                                    <dd className="text-app-label text-right">{value}</dd>
                                </div>
                            ))}
                        </dl>
                        {unconfirmed ? (
                            <div className="mt-4">
                                <Notice text={copy.alreadyNotConfirmed} />
                            </div>
                        ) : null}
                        <div className="mt-6 flex flex-col gap-2">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                                {plan.store === "stripe" ? (
                                    <Button
                                        disabled={manage.isPending || manageRecovery.blocked}
                                        onClick={() => manage.mutate()}
                                        size="lg"
                                        variant="outline"
                                    >
                                        {copy.managePlan}
                                    </Button>
                                ) : null}
                                <Button
                                    disabled={refresh.isPending || refreshRecovery.blocked}
                                    onClick={() => refresh.mutate()}
                                    size="lg"
                                >
                                    {unconfirmed ? copy.checkAgain : copy.openDashboard}
                                </Button>
                            </div>
                            <RecoveryStatus
                                className="justify-end"
                                failure={manageRecovery.failure}
                                onRetry={() => manage.mutate()}
                                provider="Stripe"
                            />
                            <RecoveryStatus
                                className="justify-end"
                                failure={refreshRecovery.failure}
                                onRetry={() => refresh.mutate()}
                                provider="billing"
                            />
                        </div>
                    </OfferCard>
                    <div className="mt-6">
                        <JoinedProfiles personal />
                    </div>
                </>
            }
            stale={stale}
            step="lifetime"
        />
    );
}

function AlreadyPro({
    plan,
    stale,
    unconfirmedAtStart,
}: {
    plan: BillingPlan;
    stale: PlanStale | null;
    unconfirmedAtStart: boolean;
}) {
    const copy = useIntlayer("paywall");
    const { country } = useLoaderData({ from: "__root__" });
    const joined = useJoinedProfiles();
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const onJoined = joinedProfileOf(joined, loaded?.profileId ?? null) !== null;
    const refreshRecovery = useRecovery();
    const refresh = useMutation({
        mutationFn: () => convexClient().action(api.billing.restore, {}),
        onError: (error) => {
            refreshRecovery.fail(error);
        },
        onMutate: () => refreshRecovery.clear(),
        onSuccess: (answer) => {
            if (answer === "restored") {
                window.location.assign("/?restore=confirmed");
            }
        },
    });
    const manage = usePortal();
    const switchPortal = usePortal({ country });
    if (plan.state === "lifetime") {
        return <LifetimePro plan={plan} stale={stale} unconfirmedAtStart={unconfirmedAtStart} />;
    }
    const unconfirmed =
        refresh.isError ||
        (refresh.isSuccess && refresh.data !== "restored") ||
        (unconfirmedAtStart && !refresh.isSuccess);
    const view = heldViewOf({ addOn: plan.addOn, period: plan.plan, store: plan.store, tier: plan.tier });
    const heldPrice =
        view.priceCoversColumn && plan.price && !unconfirmed
            ? { amount: plan.price.amount, currency: plan.price.currency }
            : null;
    return (
        <PaywallFrame
            actions={<SessionEmail />}
            card={
                <>
                    <OfferCard sub={copy.heldSub} title={copy.proIsOn}>
                        <FactsStrip plan={plan} unconfirmed={unconfirmed} />
                        {unconfirmed ? (
                            <div className="mt-4">
                                <Notice text={copy.alreadyNotConfirmed} />
                            </div>
                        ) : null}
                        <div className="border-app-rule mt-6 flex flex-col gap-4 border-t pt-4">
                            <OfferLinks
                                disabled={refreshRecovery.blocked}
                                onRestore={() => refresh.mutate()}
                                recovery={
                                    <RecoveryStatus
                                        failure={refreshRecovery.failure}
                                        onRetry={() => refresh.mutate()}
                                        provider="billing"
                                    />
                                }
                                restoring={refresh.isPending}
                            />
                            <div className="flex flex-wrap items-center gap-2">
                                {plan.store === "stripe" ? (
                                    <Button
                                        disabled={manage.isPending || manage.recovery.blocked}
                                        onClick={() => manage.mutate()}
                                        size="lg"
                                    >
                                        {copy.managePlan}
                                    </Button>
                                ) : null}
                                <Button
                                    className="text-app-tint"
                                    disabled={refresh.isPending || refreshRecovery.blocked}
                                    onClick={() => refresh.mutate()}
                                    size="lg"
                                    variant="outline"
                                >
                                    {unconfirmed ? copy.checkAgain : copy.openDashboard}
                                </Button>
                            </div>
                            <RecoveryStatus
                                failure={manage.recovery.failure}
                                onRetry={() => manage.mutate()}
                                provider="Stripe"
                            />
                            <RecoveryStatus
                                failure={switchPortal.recovery.failure}
                                onRetry={() => switchPortal.mutate()}
                                provider="Stripe"
                            />
                        </div>
                    </OfferCard>
                    <div className="mt-6">
                        <JoinedProfiles personal={onJoined} />
                    </div>
                </>
            }
            rail={
                <CompareTable
                    heldPrice={heldPrice}
                    mode="held"
                    onSwitch={view.canSwitch ? () => switchPortal.mutate() : undefined}
                    period={view.period}
                    switching={switchPortal.isPending || switchPortal.recovery.blocked}
                    tier={view.column}
                />
            }
            stale={stale}
            step="held"
        />
    );
}

function JoinedProfiles({ personal = false }: { personal?: boolean }) {
    const shareCopy = useIntlayer("profile-sharing");
    const profileCopy = useIntlayer("profiles");
    const joined = useJoinedProfiles();
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    if (joined.length === 0) {
        return null;
    }
    return (
        <SettingsCard title={shareCopy.sharedWithYou}>
            {personal ? (
                <Row label={profileCopy.personal} leading={<ProfileTile look={PERSONAL_LOOK} size="sm" />}>
                    <Button
                        disabled={loaded?.profileId === null}
                        onClick={() => switchToProfile(null).catch(() => undefined)}
                        size="sm"
                        variant="outline"
                    >
                        {shareCopy.open}
                    </Button>
                </Row>
            ) : null}
            {joined.map((profile) => (
                <Row
                    key={profile.profileId}
                    label={profile.look.name}
                    leading={<ProfileTile look={joinedLook(profile)} size="sm" />}
                >
                    <Button
                        disabled={loaded?.profileId === profile.profileId}
                        onClick={() => switchToProfile(profile.profileId).catch(() => undefined)}
                        size="sm"
                        variant="outline"
                    >
                        {shareCopy.open}
                    </Button>
                </Row>
            ))}
        </SettingsCard>
    );
}

function BuyOffer({
    buyBlocked,
    buyFailure,
    busy,
    disabledRestore,
    endedHeading,
    endedSub,
    failed,
    message,
    mode,
    needsAccount,
    onBuy,
    onPeriod,
    onRestore,
    period,
    restoreFailure,
    restoring,
    stale,
}: {
    buyBlocked: boolean;
    buyFailure: RecoveryFailure | null;
    busy: boolean;
    disabledRestore: boolean;
    endedHeading: ReactNode;
    endedSub: ReactNode;
    failed: boolean;
    message: ReactNode;
    mode: ProOfferMode;
    needsAccount: boolean;
    onBuy: () => void;
    onPeriod: (period: Period) => void;
    onRestore: () => void;
    period: Period;
    restoreFailure: RecoveryFailure | null;
    restoring: boolean;
    stale: PlanStale | null;
}) {
    const copy = useIntlayer("paywall");
    const { locale } = useLocale();
    const { country } = useLoaderData({ from: "__root__" });
    const tier: SoldTier = mode.tier;
    const here = useLocation({ select: (location) => location.pathname + location.searchStr });
    const back = new URL(here, "https://app.invalid");
    // Signing in reloads /pro from its address, so the address carries what was picked since.
    if (back.pathname === "/pro" && period !== "lifetime") {
        back.searchParams.set("plan", period);
        back.searchParams.set("tier", tier === "pro_banking" ? "banking" : "pro");
    }
    const redirect = back.pathname + back.search;
    const prices = paywallPrices(country, locale);
    return (
        <PaywallFrame
            actions={needsAccount ? <GuestActions /> : <AccountActions />}
            card={
                <>
                    <OfferCard sub={endedSub ?? copy.sub} title={endedHeading ?? copy.title}>
                        <div className="mt-6">
                            <OfferPeriods onPeriod={onPeriod} period={period} prices={prices} tier={tier} />
                            <fieldset className="border-app-rule mt-4 min-w-0 border-y">
                                <legend className="sr-only">{copy.plans.label}</legend>
                                {(["pro", "pro_banking"] as const).map((key) => (
                                    <label
                                        key={key}
                                        className="border-app-rule flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-b py-4 last:border-0"
                                    >
                                        <input
                                            type="radio"
                                            name="tier"
                                            value={key}
                                            checked={tier === key}
                                            onChange={() => mode.onTier(key)}
                                            className="accent-app-tint size-4 shrink-0"
                                        />
                                        <span className="text-app-body flex-1 font-medium">
                                            {key === "pro" ? copy.compare.header.pro : copy.compare.header.banking}
                                        </span>
                                        <PriceBlock
                                            period={period}
                                            price={key === "pro" ? prices.pro : prices.proBanking}
                                        />
                                    </label>
                                ))}
                            </fieldset>
                        </div>
                        <KeepLine />
                        {needsAccount ? (
                            <>
                                <p className="text-muted-foreground text-app-label mt-4">{copy.needsAccount}</p>
                                <Button
                                    className="mt-3 w-full"
                                    render={
                                        <a
                                            aria-label={copy.signIn.value}
                                            href={`/login?${new URLSearchParams({ redirect })}`}
                                        />
                                    }
                                >
                                    {copy.signIn}
                                </Button>
                                <div className="border-app-rule mt-4 border-t pt-4">
                                    <OfferLinks />
                                </div>
                            </>
                        ) : (
                            <>
                                {failed ? <PurchaseFailed /> : null}
                                {!failed && message ? <Notice text={message} /> : null}
                                <OfferFooter
                                    cta={
                                        <>
                                            <OfferCta
                                                busy={busy}
                                                disabled={restoring || buyBlocked}
                                                failed={failed}
                                                mode={mode}
                                                onClick={onBuy}
                                                period={period}
                                            />
                                            <RecoveryStatus
                                                className="mt-2"
                                                failure={buyFailure}
                                                onRetry={busy || restoring ? undefined : onBuy}
                                                provider="billing"
                                            />
                                        </>
                                    }
                                    disabledRestore={disabledRestore}
                                    emphasizeRestore={failed}
                                    onRestore={onRestore}
                                    recovery={
                                        <RecoveryStatus
                                            failure={restoreFailure}
                                            onRetry={busy || restoring ? undefined : onRestore}
                                            provider="billing"
                                        />
                                    }
                                    restoring={restoring}
                                />
                            </>
                        )}
                    </OfferCard>
                    <div className="mt-6">
                        <JoinedProfiles />
                    </div>
                </>
            }
            rail={<CompareTable mode="offer" tier={tier} />}
            stale={stale}
            step="offer"
        />
    );
}

function PaywallFrame({
    actions,
    card,
    rail,
    stale,
    step,
}: {
    actions: ReactNode;
    card: ReactNode;
    rail?: ReactNode;
    stale: PlanStale | null;
    step: string;
}) {
    return (
        <AuthSplit actions={actions} panel={rail} panelOnCompact rail={rail !== undefined} step={step}>
            <div className="flex flex-col gap-4">
                {stale ? (
                    <StaleLine
                        at={stale.at}
                        error={stale.error}
                        onRetry={stale.retry}
                        provider="billing"
                        retrying={stale.retrying}
                    />
                ) : null}
                {card}
            </div>
        </AuthSplit>
    );
}

interface PaywallProps {
    checkout?: string;
    entry?: { campaign: Campaign; from: string | undefined; period: SoldPeriod; tier: SoldTier };
    restore?: "confirmed";
}

function usePaywallOffer({ checkout, entry }: PaywallProps) {
    const [tier, setTier] = useState<SoldTier>(entry?.tier ?? "pro");
    const [period, setPeriod] = useState<Period>(entry?.period ?? "annual");
    const mode: ProOfferMode = { onTier: setTier, tier };
    const buy = useOfferCheckout(
        (offer) =>
            track({
                event: "purchase_started",
                properties: {
                    ...entry?.campaign,
                    from: entry?.from,
                    plan: OFFERS[offer].period,
                    tier: OFFERS[offer].tier,
                },
            }),
        entry && { ...entry.campaign, from: entry.from, returnTo: "pro" }
    );
    useOnMount(() => {
        if (checkout !== undefined) {
            return;
        }
        if (!entry) {
            track({ event: "paywall_viewed" });
            return;
        }
        // On a direct load the parent account route identifies the visitor after this mount.
        queueMicrotask(() =>
            track({
                event: "paywall_viewed",
                properties: { ...entry.campaign, from: entry.from, plan: entry.period, tier: entry.tier },
            })
        );
    });
    return { buy, mode, period, setPeriod };
}

function useCheckoutConfirm({ checkout, entry }: PaywallProps) {
    const confirming = checkout !== undefined && checkout !== CHECKOUT_CONFIRMED;
    const confirm = useQuery({
        enabled: confirming,
        queryFn: async () => {
            const answer = await convexClient().action(api.billing.confirmCheckout, { sessionId: checkout ?? "" });
            if (answer === "unlocked" && entry === undefined) {
                window.location.replace(`/?checkout=${CHECKOUT_CONFIRMED}`);
            }
            return answer;
        },
        queryKey: ["billing", "confirm", checkout],
        ...confirmationOptions,
    });
    // A deep link stays on /pro for the app step; a purchase from the dashboard keeps its toast.
    const unlocking = confirming && (confirm.isPending || confirm.isFetching || confirm.data === "unlocked");
    return { confirm, confirming, unlocking, welcome: entry !== undefined && confirm.data === "unlocked" };
}

function usePaywallRestore() {
    const recovery = useRecovery();
    const restore = useMutation({
        mutationFn: () => convexClient().action(api.billing.restore, {}),
        onError: (error) => {
            recovery.fail(error);
        },
        onMutate: () => recovery.clear(),
        onSuccess: (answer) => {
            if (answer === "restored") {
                window.location.assign("/?restore=confirmed");
            }
        },
    });
    return { recovery, restore };
}

function ConfirmingOffer({
    confirm,
    confirmRecovery,
    disabledRestore,
    onRestore,
    recovery,
    restoreMessage,
    restoring,
}: {
    confirm: {
        data: "unlocked" | "unpaid" | "unconfirmed" | undefined;
        isError: boolean;
        isFetching: boolean;
        refetch: () => void;
    };
    confirmRecovery: { failure: RecoveryFailure | null; limited: boolean };
    disabledRestore: boolean;
    onRestore: () => void;
    recovery: ReactNode;
    restoreMessage: ReactNode;
    restoring: boolean;
}) {
    const copy = useIntlayer("paywall");
    const { failure } = confirmRecovery;
    return (
        <OfferCard sub={copy.sub} title={copy.title}>
            <div className="mt-5">
                <Notice icon={restoreMessage ? "warning" : "time"} text={restoreMessage ?? copy.notConfirmed} />
                {failure ? (
                    <p className="text-app-body text-muted-foreground mt-2">
                        <RecoveryMessage failure={failure} provider="billing" />
                    </p>
                ) : null}
            </div>
            <Button
                className="mt-4 w-full"
                disabled={confirm.isFetching || restoring || confirmRecovery.limited}
                onClick={() => confirm.refetch()}
                size="lg"
            >
                {copy.tryAgain}
            </Button>
            <div className="border-app-rule mt-4 border-t pt-4">
                <OfferLinks
                    disabled={disabledRestore}
                    onRestore={onRestore}
                    recovery={recovery}
                    restoring={restoring}
                />
            </div>
        </OfferCard>
    );
}

export function Paywall({ checkout, entry, restore: restored }: PaywallProps) {
    const copy = useIntlayer("paywall");
    const expiry = useExpiry();
    const plan = usePlan();
    const { buy, mode, period, setPeriod } = usePaywallOffer({ checkout, entry });
    const { confirm, confirming, unlocking, welcome } = useCheckoutConfirm({ checkout, entry });
    const { recovery: restoreRecovery, restore } = usePaywallRestore();
    const confirmRecovery = useQueryRecovery(confirm.error);
    const restoring = restore.isPending || restore.data === "restored";
    const busy = unlocking || buy.isPending || buy.data?.kind === "redirect";
    const purchaseBusy = busy || restoring;
    const disabledRestore = purchaseBusy || restoreRecovery.blocked;
    const onRestore = () => {
        if (!purchaseBusy && !restoreRecovery.limited) {
            restore.mutate();
        }
    };
    const needsAccount = buy.data?.kind === "signedOut";
    const restoreMessage = restoreNotice(restore.data, restore.isError && !isRecoveryError(restore.error), copy);
    const restoreRecoveryNode = (
        <RecoveryStatus
            failure={restoreRecovery.failure}
            onRetry={purchaseBusy ? undefined : onRestore}
            provider="billing"
        />
    );
    const ended = plan.data?.state === "ended" ? plan.data : null;
    const { endedSub } = copy;
    let endedHeading: ReactNode;
    let endedNote: ReactNode;
    if (ended) {
        const endedOn = expiry(ended);
        endedHeading = endedOn ? copy.endedOn({ date: endedOn }) : copy.headline;
        endedNote = endedSub;
    }
    const planFailure = useKeptFailure(plan.error, plan.isFetching);
    const stalePlan: PlanStale | null =
        plan.data && planFailure.error
            ? {
                  at: plan.dataUpdatedAt,
                  error: planFailure.error,
                  retry: () => plan.refetch(),
                  retrying: plan.isFetching,
              }
            : null;
    const frame = (card: ReactNode, step: string) => (
        <PaywallFrame
            actions={needsAccount ? <GuestActions /> : <AccountActions />}
            card={
                <>
                    {card}
                    <div className="mt-6">
                        <JoinedProfiles />
                    </div>
                </>
            }
            stale={stalePlan}
            step={step}
        />
    );
    const failureCard = (failure: Error, retrying: boolean) =>
        frame(
            <OfferCard sub={copy.sub} title={copy.title}>
                {restoreMessage ? <Notice text={restoreMessage} /> : null}
                <div className="mt-5">
                    <LoadError
                        error={failure}
                        kind="panel"
                        onRetry={() => plan.refetch()}
                        provider="billing"
                        retrying={retrying}
                        title={copy.plansUnavailable}
                    />
                </div>
                <div className="border-app-rule mt-4 border-t pt-4">
                    <OfferLinks
                        disabled={disabledRestore}
                        onRestore={onRestore}
                        recovery={restoreRecoveryNode}
                        restoring={restoring}
                    />
                </div>
            </OfferCard>,
            "unavailable"
        );

    if (checkout === CHECKOUT_CONFIRMED) {
        return frame(
            <OfferCard sub={copy.sub} title={copy.title}>
                <div className="mt-5">
                    <Notice text={restoreMessage ?? copy.didNotUnlock} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                    <Button disabled={disabledRestore} onClick={onRestore} size="lg">
                        {restoring ? copy.restoring : copy.restore}
                    </Button>
                    <Button
                        render={<a aria-label={copy.writeToSupport.value} href={`mailto:${SUPPORT_EMAIL}`} />}
                        size="lg"
                        variant="outline"
                    >
                        {copy.writeToSupport}
                    </Button>
                    {restoreRecoveryNode}
                </div>
                <div className="border-app-rule mt-4 border-t pt-4">
                    <OfferLinks />
                </div>
            </OfferCard>,
            "confirm"
        );
    }
    if (welcome) {
        return frame(<ProWelcome />, "welcome");
    }
    if (confirming && (confirm.isError || confirm.data === "unconfirmed")) {
        return frame(
            <ConfirmingOffer
                confirm={confirm}
                confirmRecovery={confirmRecovery}
                disabledRestore={disabledRestore}
                onRestore={onRestore}
                recovery={restoreRecoveryNode}
                restoreMessage={restoreMessage}
                restoring={restoring}
            />,
            "confirming"
        );
    }
    if (planFailure.error && plan.data === undefined) {
        return failureCard(planFailure.error, planFailure.retrying);
    }
    if (plan.isPending) {
        return frame(
            <PlanPending
                disabledRestore={disabledRestore}
                onRestore={onRestore}
                recovery={restoreRecoveryNode}
                restoreMessage={restoreMessage}
                restoring={restoring}
            />,
            "pending"
        );
    }
    if (!plan.data) {
        return failureCard(new Error(copy.plansUnavailable.value), false);
    }
    if (plan.data.state === "unbilled") {
        return frame(
            <PlanUnbilled
                disabledRestore={disabledRestore}
                onRestore={onRestore}
                recovery={restoreRecoveryNode}
                restoreMessage={restoreMessage}
                restoring={restoring}
            />,
            "unbilled"
        );
    }
    if (HELD_STATES.has(plan.data.state) && !confirming) {
        return <AlreadyPro plan={plan.data} stale={stalePlan} unconfirmedAtStart={restored !== undefined} />;
    }
    if (restored !== undefined) {
        return frame(
            <OfferCard sub={copy.sub} title={copy.title}>
                <div className="mt-5">
                    <Notice
                        icon={restoreMessage ? "warning" : "time"}
                        text={restoreMessage ?? copy.restoreNotConfirmed}
                    />
                </div>
                <Button className="mt-4 w-full" disabled={restoring} onClick={() => window.location.reload()} size="lg">
                    {copy.tryAgain}
                </Button>
                <div className="border-app-rule mt-4 border-t pt-4">
                    <OfferLinks
                        disabled={disabledRestore}
                        onRestore={onRestore}
                        recovery={restoreRecoveryNode}
                        restoring={restoring}
                    />
                </div>
            </OfferCard>,
            "restore"
        );
    }
    const message = buyNoticeOf(buy, restoreRecovery.failure !== null, restoreMessage, copy);
    const failed = confirm.data === "unpaid";
    const buyNow = () => {
        const offer = offerOf(mode, period);
        if (offer && !purchaseBusy && !buy.recovery.limited) {
            buy.mutate(offer);
        }
    };
    return (
        <BuyOffer
            buyBlocked={buy.recovery.blocked}
            buyFailure={buy.recovery.failure}
            busy={busy}
            disabledRestore={disabledRestore}
            endedHeading={endedHeading}
            endedSub={endedNote}
            failed={failed}
            message={message}
            mode={mode}
            needsAccount={needsAccount}
            onBuy={buyNow}
            onPeriod={setPeriod}
            onRestore={onRestore}
            period={period}
            restoreFailure={restoreRecovery.failure}
            restoring={restoring}
            stale={stalePlan}
        />
    );
}
