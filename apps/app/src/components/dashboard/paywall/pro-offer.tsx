import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import ReloadIcon from "@hugeicons/core-free-icons/ReloadIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Campaign, CheckoutOptions } from "@outlayr/backend/confect/checkout";
import { OFFERS, OfferId } from "@outlayr/money/pro-catalog";
import type { Period, SoldTier } from "@outlayr/money/pro-catalog";
import { SUPPORT_EMAIL } from "@outlayr/shared/urls";
import { useMutation } from "@tanstack/react-query";
import { useLoaderData, useRouteContext } from "@tanstack/react-router";
import { Alert } from "panelui-web/alert";
import { Button } from "panelui-web/button";
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { SiteLink } from "@/components/site-link";
import { useRecovery } from "@/components/ui/recovery";
import { SwapText } from "@/components/ui/swap-text";
import { purchaseMutationKey, startCheckout } from "@/lib/billing";
import { useNumberLocale } from "@/lib/exchange-locale";
import { paywallPrices } from "@/lib/paywall-prices";
import { wholePercentFormat } from "@/lib/percent-format";
import { bindSale, finishSale, purchaseSale, startSale } from "@/lib/purchase-analytics";
import type { PurchaseTrigger } from "@/lib/purchase-analytics";
import { currentToken } from "@/lib/session";
import { cn } from "@/lib/utils";

export interface ProOfferMode {
    onTier: (tier: SoldTier) => void;
    tier: SoldTier;
}

type Prices = ReturnType<typeof paywallPrices>;

/** A quiet line above a card's action: what went wrong, or what is still pending. */
export function Notice({ icon = "warning", text }: { icon?: "time" | "warning"; text: ReactNode }) {
    return (
        <Alert variant="plain">
            <Alert.Icon className="text-muted-foreground">
                <HugeiconsIcon icon={icon === "time" ? Clock01Icon : AlertCircleIcon} size={16} strokeWidth={2} />
            </Alert.Icon>
            <Alert.Description className="text-foreground">{text}</Alert.Description>
        </Alert>
    );
}

/** The offer a CTA for this mode and period starts, or null when only the portal can change it. */
export function offerOf(mode: ProOfferMode, period: Period): OfferId | null {
    const found = OfferId.literals.find((offer) => OFFERS[offer].tier === mode.tier && OFFERS[offer].period === period);
    return found ?? null;
}

/** The checkout every card uses, so a redirect and an already-Pro answer land in the same place. */
export interface CheckoutSale {
    campaign?: Campaign & { from?: string };
    trigger: PurchaseTrigger;
}

export function useOfferCheckout(sale: CheckoutSale, options?: CheckoutOptions) {
    const { session } = useRouteContext({ from: "__root__" });
    const { country } = useLoaderData({ from: "__root__" });
    const recovery = useRecovery();
    const mutation = useMutation({
        mutationKey: purchaseMutationKey,
        mutationFn: async (offer: OfferId) => {
            startSale(purchaseSale(offer, country, sale.trigger), sale.campaign);
            const answer = await startCheckout(offer, await currentToken(session), options);
            if (answer.kind === "redirect") {
                bindSale(answer.url);
                window.location.assign(answer.url);
            } else {
                finishSale(answer.kind === "alreadyPro" ? "already_pro" : "unavailable");
            }
            if (answer.kind === "alreadyPro") {
                window.location.assign(options?.returnTo === "plan" ? "/settings/plan" : "/");
            }
            return answer;
        },
        onError: (error) => {
            finishSale("failed");
            recovery.fail(error);
        },
        onMutate: () => {
            recovery.clear();
        },
    });
    return { ...mutation, recovery };
}

export function OfferCard({
    children,
    className,
    sub,
    title,
}: {
    children: ReactNode;
    className?: string;
    sub?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={cn("app-rise-in w-full", className)}>
            <h1 className="text-app-figure font-semibold tracking-tight">{title}</h1>
            {sub ? <p className="text-muted-foreground text-app-body mt-2">{sub}</p> : null}
            {children}
        </section>
    );
}

export function SegmentedControl<T extends string>({
    label,
    onChange,
    options,
    value,
}: {
    label: string;
    onChange: (value: T) => void;
    options: readonly { label: ReactNode; note?: ReactNode; value: T }[];
    value: T;
}) {
    const radioName = useId();
    return (
        <div aria-label={label} className="bg-app-fill rounded-app-sm inline-flex max-w-full p-0.5" role="radiogroup">
            {options.map((option) => {
                const active = value === option.value;
                return (
                    <label
                        className={cn(
                            "text-app-label rounded-app-xs has-[:focus-visible]:ring-app-tint relative flex min-h-8 cursor-pointer flex-wrap items-center gap-x-1.5 px-3 py-1 font-medium has-[:focus-visible]:ring-2",
                            active
                                ? "bg-app-group text-foreground shadow-app-segment app-segment-in"
                                : "text-muted-foreground hover:text-foreground"
                        )}
                        key={option.value}
                    >
                        <input
                            checked={active}
                            className="sr-only"
                            name={radioName}
                            onChange={() => onChange(option.value)}
                            type="radio"
                            value={option.value}
                        />
                        {option.label}
                        {option.note ? (
                            <span className="text-app-tint text-app-caption font-mono tabular-nums">{option.note}</span>
                        ) : null}
                    </label>
                );
            })}
        </div>
    );
}

export function OfferPeriods({
    onPeriod,
    period,
    prices,
    tier,
}: {
    onPeriod: (period: Period) => void;
    period: Period;
    prices: Prices;
    tier: SoldTier;
}) {
    const copy = useIntlayer("paywall");
    const percent = wholePercentFormat(useNumberLocale());
    const price = tier === "pro_banking" ? prices.proBanking : prices.pro;
    return (
        <SegmentedControl
            label={copy.periodsLabel.value}
            onChange={onPeriod}
            options={[
                {
                    label: copy.plans.annual,
                    note: copy.compare.save({ percent: percent(price.saving / 100) }),
                    value: "annual",
                },
                { label: copy.plans.monthly, value: "monthly" },
            ]}
            value={period}
        />
    );
}

export function KeepLine() {
    const copy = useIntlayer("paywall");
    return (
        <p className="text-muted-foreground text-app-caption mt-3 flex items-center gap-1.5">
            <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} strokeWidth={2.2} />
            {copy.keep}
        </p>
    );
}

export function PurchaseFailed() {
    const copy = useIntlayer("paywall");
    return (
        <div className="app-rise-in border-app-rule mt-4 flex items-start gap-3 border-t pt-3" role="alert">
            <HugeiconsIcon className="text-app-warn mt-0.5 shrink-0" icon={AlertCircleIcon} size={16} strokeWidth={2} />
            <div className="min-w-0 flex-1">
                <p className="text-app-label font-semibold">{copy.failed.title}</p>
                <p className="text-app-caption text-muted-foreground">{copy.failed.body}</p>
            </div>
            <a
                className="text-app-label text-foreground shrink-0 font-medium hover:underline"
                href={`mailto:${SUPPORT_EMAIL}`}
            >
                {copy.writeToSupport}
            </a>
        </div>
    );
}

export function OfferLinks({
    disabled = false,
    emphasizeRestore = false,
    onRestore,
    recovery,
    restoring = false,
}: {
    disabled?: boolean;
    emphasizeRestore?: boolean;
    onRestore?: () => void;
    recovery?: ReactNode;
    restoring?: boolean;
}) {
    const copy = useIntlayer("paywall");
    return (
        <div className="text-muted-foreground text-app-caption flex flex-wrap items-center gap-4">
            {onRestore ? (
                <button
                    className={cn("hover:text-foreground disabled:cursor-default", emphasizeRestore && "font-semibold")}
                    disabled={restoring || disabled}
                    onClick={onRestore}
                    type="button"
                >
                    {restoring ? copy.restoring : copy.restore}
                </button>
            ) : null}
            {recovery}
            <SiteLink className="hover:text-foreground" to="/terms">
                {copy.terms}
            </SiteLink>
            <SiteLink className="hover:text-foreground" to="/privacy">
                {copy.privacy}
            </SiteLink>
        </div>
    );
}

export function OfferFooter({
    cta,
    disabledRestore = false,
    emphasizeRestore = false,
    onRestore,
    recovery,
    restoring = false,
}: {
    cta: ReactNode;
    disabledRestore?: boolean;
    emphasizeRestore?: boolean;
    onRestore?: () => void;
    recovery?: ReactNode;
    restoring?: boolean;
}) {
    const copy = useIntlayer("paywall");
    return (
        <div className="border-app-rule mt-4 flex flex-col gap-4 border-t pt-4">
            <div className="flex flex-col gap-1.5">
                <OfferLinks
                    disabled={disabledRestore}
                    emphasizeRestore={emphasizeRestore}
                    onRestore={onRestore}
                    recovery={recovery}
                    restoring={restoring}
                />
                <p className="text-muted-foreground text-app-caption">{copy.checkoutBy}</p>
            </div>
            <div className="max-sm:bg-app-bg max-sm:sticky max-sm:bottom-0 max-sm:pb-[env(safe-area-inset-bottom)]">
                {cta}
            </div>
        </div>
    );
}

export function OfferCta({
    busy = false,
    disabled,
    failed = false,
    mode,
    onClick,
    period,
}: {
    busy?: boolean;
    disabled: boolean;
    failed?: boolean;
    mode: ProOfferMode;
    onClick: () => void;
    period: Period;
}) {
    const copy = useIntlayer("paywall");
    const { locale } = useLocale();
    const { country } = useLoaderData({ from: "__root__" });
    const prices = paywallPrices(country, locale);
    let label: ReactNode;
    if (failed) {
        label = copy.tryAgain;
    } else if (period === "monthly") {
        label =
            mode.tier === "pro_banking"
                ? copy.ctaSubscribeMonth({ price: prices.proBanking.monthly })
                : copy.ctaSubscribeMonth({ price: prices.pro.monthly });
    } else {
        label =
            mode.tier === "pro_banking"
                ? copy.ctaSubscribeYear({ price: prices.proBanking.annual })
                : copy.ctaSubscribeYear({ price: prices.pro.annual });
    }
    return (
        <Button
            aria-busy={busy}
            className="h-auto min-h-11 w-full py-2 whitespace-normal"
            disabled={disabled || busy}
            onClick={onClick}
            size="lg"
        >
            <SwapText swapKey={busy ? "busy" : `${failed}-${period}-${mode.tier}`}>
                {busy ? (
                    copy.unlocking
                ) : (
                    <span className="inline-flex items-center gap-2">
                        {failed ? <HugeiconsIcon icon={ReloadIcon} size={16} strokeWidth={2} /> : null}
                        {label}
                    </span>
                )}
            </SwapText>
        </Button>
    );
}
