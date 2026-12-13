import { Icon } from "@/components/icon";
import { useCopy, useLocale } from "@/lib/copy";
import { CONTAINER } from "@/lib/layout";
import { proPrices } from "@/lib/pro-prices";

const LABEL = "text-muted font-mono text-xs";
const HEADING = "text-4xl font-semibold tracking-tight md:text-5xl";
const BANKING_REGIONS: ReadonlySet<string> = new Set(["US", "CA"]);

type Tier = "account" | "banking" | "guest" | "pro";
const TIERS = ["guest", "account", "pro", "banking"] as const satisfies readonly Tier[];

export function Pricing({ visitor }: { visitor: string | null }) {
    const { plans } = useCopy("pricing");
    const { locale } = useLocale();
    const prices = proPrices(visitor, locale);
    // Banks link only in the US and Canada, so anywhere else shows the US price beside that note.
    const { banking } = visitor !== null && BANKING_REGIONS.has(visitor) ? prices : proPrices(null, locale);
    // Paid plan names are product names, so they stay in English like the app stores show them.
    const names: Record<Tier, string> = {
        account: plans.tiers.account.name,
        banking: "Pro + Banking",
        guest: plans.tiers.guest.name,
        pro: "Pro",
    };
    const price: Record<Tier, { readonly whole: string; readonly fraction: string; readonly yearly?: string }> = {
        account: { fraction: "", whole: prices.zero },
        banking: { ...banking.monthly, yearly: banking.yearly },
        guest: { fraction: "", whole: prices.zero },
        pro: { ...prices.monthly, yearly: prices.yearly },
    };
    return (
        <section className={`${CONTAINER} scroll-mt-24 py-24`} id="pricing">
            <p className={LABEL} data-reveal>
                {plans.label}
            </p>
            <h2 className={`${HEADING} mt-4 max-w-[680px] delay-100`} data-reveal>
                {plans.title}
            </h2>
            <p className="text-muted mt-6 max-w-[680px] text-lg delay-200" data-reveal>
                {plans.lead}
            </p>
            <ol className="mt-16 grid gap-x-8 gap-y-14 md:grid-cols-2 xl:grid-cols-4">
                {TIERS.map((tier, index) => {
                    const copy = plans.tiers[tier];
                    const { fraction, whole, yearly } = price[tier];
                    return (
                        <li className="border-foreground flex flex-col border-t-2 pt-6" data-reveal key={tier}>
                            <h3 className="text-lg font-semibold">{names[tier]}</h3>
                            <p className="mt-4 flex items-baseline gap-2">
                                <span className="text-4xl font-semibold tracking-tight tabular-nums">
                                    {whole}
                                    <span className="text-muted text-xl">{fraction}</span>
                                </span>
                                {yearly ? <span className="text-muted text-base">{plans.month}</span> : null}
                            </p>
                            <p className="text-muted mt-2 min-h-5 text-sm">
                                {yearly ? plans.yearly({ yearly }) : null}
                            </p>
                            {index > 0 ? <p className={`${LABEL} mt-6`}>{plans.above}</p> : null}
                            <ul className={`flex flex-col gap-3 text-base ${index > 0 ? "mt-3" : "mt-6"}`}>
                                {copy.features.map((feature) => (
                                    <li className="flex gap-3" key={feature}>
                                        <Icon className="text-tint mt-1 shrink-0" name="check" />
                                        {feature}
                                    </li>
                                ))}
                            </ul>
                            {"note" in copy ? <p className="text-muted mt-6 text-sm">{copy.note}</p> : null}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
