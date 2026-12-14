import { LANGUAGES } from "@outlayr/shared/i18n";
import { APP_URL } from "@outlayr/shared/urls";

import { RegionalPrices } from "@/components/regional-prices";
import { StoreBadges } from "@/components/store-badges";
import { useCopy, useLocale } from "@/lib/copy";
import { CONTAINER } from "@/lib/layout";
import { proPrices } from "@/lib/pro-prices";

import { Pricing } from "./pricing";

const WEB_CHECKOUT = `${APP_URL}/pro?plan=annual&from=pricing`;
// Cards issued in Venezuela are rarely accepted by Stripe, so its buyers only see the stores.
const STORES_ONLY: ReadonlySet<string> = new Set(["VE"]);

export function PricingPage({ visitor }: { visitor: string | null }) {
    const { bank, cancel, capture, country, lead, localCountry, prices, title, web, webNote } = useCopy("pricing");
    const { locale } = useLocale();
    const { lang } = LANGUAGES[locale];
    const local = proPrices(visitor, locale);
    const name = local.country
        ? (new Intl.DisplayNames(lang, { type: "region" }).of(local.country) ?? local.country)
        : null;
    return (
        <main className="pt-10 lg:pt-14" id="main">
            <header className={`${CONTAINER} mt-16`}>
                <h1
                    className="max-w-[680px] pb-2 text-4xl font-semibold tracking-tighter delay-100 md:text-6xl"
                    data-reveal
                >
                    {title}
                </h1>
                <p className="text-muted mt-6 max-w-[680px] text-lg delay-200 md:text-xl" data-reveal>
                    {lead}
                </p>
                <div className="mt-10 flex max-w-[65ch] flex-col gap-4 text-lg delay-200" data-reveal>
                    <p>
                        {prices({ monthly: local.texts.pro_monthly, yearly: local.yearly })}{" "}
                        {name ? localCountry({ country: name }) : country}
                    </p>
                    <p>{capture}</p>
                    <p>
                        {cancel} {bank}
                    </p>
                </div>
                <div className="mt-10 delay-200" data-reveal>
                    <StoreBadges lead="app-store" placement="pricing" />
                    {visitor !== null && STORES_ONLY.has(visitor) ? null : (
                        <>
                            <a
                                className="mt-5 inline-block underline underline-offset-4 hover:no-underline"
                                data-placement="pricing"
                                data-track="web_checkout_clicked"
                                data-web-checkout
                                href={WEB_CHECKOUT}
                            >
                                {web({ yearly: local.webYearly })} →
                            </a>
                            <p className="text-muted mt-2 text-sm">{webNote}</p>
                        </>
                    )}
                </div>
            </header>
            <Pricing visitor={visitor} />
            <RegionalPrices visitor={local.country} />
        </main>
    );
}
