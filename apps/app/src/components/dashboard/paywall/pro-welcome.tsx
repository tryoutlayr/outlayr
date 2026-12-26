import { APP_STORE_URL, PLAY_STORE_URL, SITE_URL } from "@outlayr/shared/urls";
import type { DeclaredLocales } from "intlayer";
import { useIntlayer, useLocale } from "react-intlayer";

import { usePortal } from "@/components/dashboard/settings/plan-parts";
import { Button } from "@/components/ui/button";
import { RecoveryStatus } from "@/components/ui/recovery";
import { authClient } from "@/lib/auth-client";

import { OfferCard } from "./pro-offer";

// The site ships one badge per language, so the European variants reuse the Spanish and Portuguese files.
const BADGE_SUFFIX = {
    de: "-de",
    en: "",
    "es-ES": "-es",
    es: "-es",
    fr: "-fr",
    it: "-it",
    ja: "-ja",
    ko: "-ko",
    nl: "-nl",
    "pt-PT": "-pt",
    pt: "-pt",
} satisfies Record<DeclaredLocales, string>;

function StoreBadges({ suffix }: { suffix: string }) {
    const copy = useIntlayer("paywall");
    return (
        <div className="mt-3 flex flex-wrap items-center gap-3">
            <a className="shrink-0" href={APP_STORE_URL} rel="noreferrer" target="_blank">
                <img
                    alt={copy.appStoreBadge.value}
                    className="h-10 w-auto"
                    height={40}
                    src={`${SITE_URL}/badges/app-store${suffix}.svg`}
                    width={120}
                />
            </a>
            <a className="shrink-0" href={PLAY_STORE_URL} rel="noreferrer" target="_blank">
                <img
                    alt={copy.googlePlayBadge.value}
                    className="h-10 w-auto"
                    height={96}
                    src={`${SITE_URL}/badges/google-play${suffix}-2x.webp`}
                    srcSet={`${SITE_URL}/badges/google-play${suffix}-2x.webp 2x, ${SITE_URL}/badges/google-play${suffix}-3x.webp 3x`}
                    width={322}
                />
            </a>
        </div>
    );
}

export function ProWelcome() {
    const copy = useIntlayer("paywall");
    const { locale } = useLocale();
    const { data: session } = authClient.useSession();
    // Settings sits behind onboarding, which a buyer fresh from an ad hasn't done, so this goes to Stripe.
    const portal = usePortal();
    return (
        <OfferCard sub={copy.welcomeSub} title={copy.proIsOn}>
            <ol className="border-app-rule mt-6 list-none border-t">
                <li className="border-app-rule flex gap-3 border-b py-3">
                    <span className="text-app-caption text-muted-foreground mt-0.5 w-3 shrink-0 font-mono tabular-nums">
                        1
                    </span>
                    <div className="min-w-0 flex-1">
                        <p className="text-app-label">{copy.welcomeGetApp}</p>
                        <StoreBadges suffix={BADGE_SUFFIX[locale]} />
                    </div>
                </li>
                <li className="border-app-rule flex gap-3 border-b py-3">
                    <span className="text-app-caption text-muted-foreground mt-0.5 w-3 shrink-0 font-mono tabular-nums">
                        2
                    </span>
                    <p className="text-app-label min-w-0 flex-1">
                        {copy.welcomeSignIn({
                            email: <span className="ph-no-capture">{session?.user.email}</span>,
                        })}
                    </p>
                </li>
                <li className="border-app-rule flex gap-3 border-b py-3">
                    <span className="text-app-caption text-muted-foreground mt-0.5 w-3 shrink-0 font-mono tabular-nums">
                        3
                    </span>
                    <p className="text-app-label min-w-0 flex-1">{copy.welcomeAuto}</p>
                </li>
            </ol>
            <div className="mt-5 hidden items-center gap-4 sm:flex">
                <img alt="" className="rounded-app-sm size-24 shrink-0" height={96} src="/download-qr.svg" width={96} />
                <p className="text-app-caption text-muted-foreground min-w-0">{copy.welcomeScan}</p>
            </div>
            <div className="border-app-rule mt-6 border-t pt-4">
                <Button
                    className="w-full"
                    render={<a aria-label={copy.openWeb.value} href="/" />}
                    size="lg"
                    variant="default"
                >
                    {copy.openWeb}
                </Button>
                <p className="mt-3 flex flex-wrap items-center justify-center gap-2 text-center">
                    <button
                        className="text-app-caption text-muted-foreground hover:text-foreground disabled:opacity-50"
                        disabled={portal.isPending || portal.recovery.blocked}
                        onClick={() => portal.mutate()}
                        type="button"
                    >
                        {copy.managePlan}
                    </button>
                    <RecoveryStatus
                        failure={portal.recovery.failure}
                        onRetry={() => portal.mutate()}
                        provider="Stripe"
                    />
                </p>
            </div>
        </OfferCard>
    );
}
