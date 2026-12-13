import { LANGUAGES } from "@outlayr/shared/i18n";

import { RegionalPrices } from "@/components/regional-prices";
import { useCopy, useLocale } from "@/lib/copy";
import { CONTAINER } from "@/lib/layout";
import { proPrices } from "@/lib/pro-prices";

import { Pricing } from "./pricing";

export function PricingPage({ visitor }: { visitor: string | null }) {
    const { bank, cancel, capture, country, lead, localCountry, prices, title } = useCopy("pricing");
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
            </header>
            <Pricing visitor={visitor} />
            <RegionalPrices visitor={local.country} />
        </main>
    );
}
