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
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { SiteLink } from "@/components/site-link";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useRecovery } from "@/components/ui/recovery";
import { SwapText } from "@/components/ui/swap-text";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { purchaseMutationKey, startCheckout } from "@/lib/billing";
import { useNumberLocale } from "@/lib/exchange-locale";
import type { paywallPrices } from "@/lib/paywall-prices";
import { wholePercentFormat } from "@/lib/percent-format";
import { bindSale, finishSale, purchaseSale, startSale } from "@/lib/purchase-analytics";
import type { PurchaseTrigger } from "@/lib/purchase-analytics";
import { currentToken } from "@/lib/session";
import { cn } from "@/lib/utils";

import { PriceFigure } from "./compare-table";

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
    action,
    children,
    className,
    sub,
    title,
}: {
    action?: ReactNode;
    children: ReactNode;
    className?: string;
    sub?: ReactNode;
    title: ReactNode;
}) {
    return (
        <section className={cn("app-rise-in w-full", className)} data-flow-group>
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-3">
                <div className="min-w-0 flex-1">
                    <h1 className="text-app-figure font-semibold tracking-tight">{title}</h1>
                    {sub ? <p className="text-muted-foreground text-app-body mt-2">{sub}</p> : null}
                </div>
                {action}
            </div>
            {children}
        </section>
    );
}

export function TierSwitch({ className, mode }: { className?: string; mode: ProOfferMode }) {
    const copy = useIntlayer("paywall");
    return (
        <ToggleGroup
            aria-label={copy.plans.label.value}
            className={cn("w-fit shrink-0", className)}
            onValueChange={(next) => {
                const [value] = next;
                if (value === "pro" || value === "pro_banking") {
                    mode.onTier(value);
                }
            }}
            value={[mode.tier]}
            variant="segmented"
        >
            {(["pro", "pro_banking"] as const).map((key) => {
                const label = key === "pro" ? copy.compare.header.pro : copy.compare.header.banking;
                return (
                    <ToggleGroupItem className="max-sm:h-11" aria-label={label.value} key={key} value={key}>
                        {label}
                    </ToggleGroupItem>
                );
            })}
        </ToggleGroup>
    );
}

export function PeriodTiles({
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
    const radioName = useId();
    const options = [
        { figure: price.figures.monthly, key: "monthly" as const, label: copy.plans.monthly },
        {
            figure: price.figures.annual,
            key: "annual" as const,
            label: copy.plans.annual,
            note: copy.compare.save({ percent: percent(price.saving / 100) }),
        },
    ];
    return (
        <RadioGroup
            aria-label={copy.periodsLabel.value}
            className="grid grid-cols-2 gap-3"
            onValueChange={(next) => {
                if (next === "monthly" || next === "annual") {
                    onPeriod(next);
                }
            }}
            value={period}
        >
            {options.map((option) => {
                const id = `${radioName}-${option.key}`;
                const selected = period === option.key;
                return (
                    <div
                        className={cn(
                            "rounded-app-lg flex min-w-0 items-center gap-2.5 border px-3 py-3 transition-[border-color,background-color] duration-(--duration-app-press) ease-(--ease-app-dissolve)",
                            selected
                                ? "border-app-tint bg-app-selected"
                                : "border-app-rule bg-app-group hover:border-app-edge"
                        )}
                        key={option.key}
                    >
                        <RadioGroupItem aria-label={option.label.value} id={id} value={option.key} />
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5" htmlFor={id}>
                            <span className="min-w-0 flex-1">
                                <span className="text-app-body text-app-ink block font-medium">{option.label}</span>
                                {"note" in option && option.note ? (
                                    <span className="text-app-muted text-app-caption block">{option.note}</span>
                                ) : null}
                            </span>
                            <span className="shrink-0 text-right">
                                <PriceFigure className="text-app-body" figure={option.figure} />
                            </span>
                        </label>
                    </div>
                );
            })}
        </RadioGroup>
    );
}

export function TypingLine() {
    const copy = useIntlayer("paywall");
    return <p className="text-app-muted text-app-caption">{copy.typingFree}</p>;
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
                    <SwapText swapKey={restoring}>{restoring ? copy.restoring : copy.restore}</SwapText>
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
    const plan = mode.tier === "pro_banking" ? copy.compare.header.banking.value : copy.compare.header.pro.value;
    let label: ReactNode = copy.ctaContinue({ plan });
    if (failed) {
        label = copy.tryAgain;
    }
    return (
        <Button
            aria-busy={busy}
            className="h-auto min-h-11 w-full py-2 whitespace-normal"
            disabled={disabled || busy}
            onClick={onClick}
            size="lg"
            type="button"
            variant="default"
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
