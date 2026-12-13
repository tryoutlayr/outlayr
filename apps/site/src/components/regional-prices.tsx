import { LANGUAGES } from "@outlayr/shared/i18n";

import { useCopy, useLocale } from "@/lib/copy";
import { CONTAINER } from "@/lib/layout";
import { PRICED_REGIONS, proPrices } from "@/lib/pro-prices";

const LABEL = "text-muted font-mono text-xs";

export function RegionalPrices({ visitor }: { visitor: string | null }) {
    const { regions } = useCopy("pricing");
    const { locale } = useLocale();
    const { lang } = LANGUAGES[locale];
    const listed: readonly string[] =
        visitor === null || PRICED_REGIONS.some((region) => region === visitor)
            ? PRICED_REGIONS
            : [...PRICED_REGIONS, visitor];
    return (
        <section className={`${CONTAINER} pb-24`} data-reveal>
            <h2 className="text-2xl font-semibold tracking-tight md:text-3xl" id="prices-by-country">
                {regions.title}
            </h2>
            <div className="mt-6 overflow-x-auto">
                <table className="w-full border-collapse text-left">
                    <thead>
                        <tr className="border-border border-b">
                            <th className={`${LABEL} py-3 pr-6 font-normal`} scope="col">
                                {regions.country}
                            </th>
                            <th className={`${LABEL} py-3 pr-6 font-normal`} scope="col">
                                {regions.plan}
                            </th>
                            <th className={`${LABEL} py-3 pr-6 text-right font-normal`} scope="col">
                                {regions.monthly}
                            </th>
                            <th className={`${LABEL} py-3 text-right font-normal`} scope="col">
                                {regions.yearly}
                            </th>
                        </tr>
                    </thead>
                    {listed.map((region) => {
                        const prices = proPrices(region, locale);
                        const country = new Intl.DisplayNames(lang, { type: "region" }).of(region) ?? region;
                        // A visitor's appended row skips Pro + Banking, which links banks only in the US and Canada.
                        const banking = PRICED_REGIONS.some((priced) => priced === region);
                        return (
                            <tbody key={region}>
                                <tr className="border-border border-b">
                                    <th
                                        className="border-border py-4 pr-6 text-left align-top font-semibold"
                                        rowSpan={banking ? 2 : 1}
                                        scope="rowgroup"
                                    >
                                        {country} ({prices.currency})
                                    </th>
                                    <th className="py-4 pr-6 text-left font-normal" scope="row">
                                        Pro
                                    </th>
                                    <td className="py-4 pr-6 text-right font-mono tabular-nums">
                                        {prices.texts.pro_monthly}
                                    </td>
                                    <td className="py-4 text-right font-mono tabular-nums">
                                        {prices.texts.pro_annual}
                                    </td>
                                </tr>
                                {banking ? (
                                    <tr className="border-border border-b">
                                        <th className="py-4 pr-6 text-left font-normal" scope="row">
                                            Pro + Banking
                                        </th>
                                        <td className="py-4 pr-6 text-right font-mono tabular-nums">
                                            {prices.texts.pro_banking_monthly}
                                        </td>
                                        <td className="py-4 text-right font-mono tabular-nums">
                                            {prices.texts.pro_banking_annual}
                                        </td>
                                    </tr>
                                ) : null}
                            </tbody>
                        );
                    })}
                </table>
            </div>
        </section>
    );
}
