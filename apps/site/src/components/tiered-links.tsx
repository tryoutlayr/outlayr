import { LANGUAGES } from "@outlayr/shared/i18n";

import { LocalizedLink } from "@/components/localized-link";
import { useLocale } from "@/lib/copy";
import { LEADS, tierOf } from "@/lib/tiered-links";
import type { TieredLink } from "@/lib/tiered-links";

function Sentence({ lead, links }: { lead: string; links: readonly TieredLink[] }) {
    const { locale } = useLocale();
    // A list part is either one of the links or the words between them.
    const parts = new Intl.ListFormat(LANGUAGES[locale].lang).formatToParts(links.map(([to]) => to));
    return (
        <p>
            {lead}{" "}
            {parts.map(({ type, value }) => {
                const link = type === "element" ? links.find(([to]) => to === value) : undefined;
                return link ? (
                    <LocalizedLink
                        className="fluid text-foreground decoration-border hover:decoration-tint underline underline-offset-4"
                        key={value}
                        to={link[0]}
                    >
                        {link[1]}
                    </LocalizedLink>
                ) : (
                    value
                );
            })}
            .
        </p>
    );
}

export function TieredLinks({ className, links }: { className: string; links: readonly TieredLink[] }) {
    const { locale } = useLocale();
    const leads = LEADS[locale];
    const product = links.filter(([to]) => tierOf(to) === 1);
    const topic = links.filter(([to]) => tierOf(to) !== 1);
    if (!leads || links.length === 0) {
        return null;
    }
    return (
        <section
            className={`${className} text-muted flex max-w-[680px] flex-col gap-4 text-lg`}
            data-reveal
            data-tiered-links
        >
            {topic.length > 0 ? <Sentence lead={leads.topic} links={topic} /> : null}
            {product.length > 0 ? <Sentence lead={leads.product} links={product} /> : null}
        </section>
    );
}
