import { StoreBadges } from "@/components/store-badges";
import { useCopy } from "@/lib/copy";

export function GetOutlayr() {
    const { cta } = useCopy("answers").labels;
    return (
        <section
            className="bg-surface mt-24 scroll-mt-24 rounded-3xl px-6 py-16 md:px-16 md:py-20"
            data-reveal
            id="get-outlayr"
        >
            <h2 className="max-w-[680px] pb-2 text-3xl font-semibold tracking-tighter md:text-5xl">{cta.title}</h2>
            <p className="text-muted mt-4 max-w-[680px] text-lg">{cta.lead}</p>
            <div className="mt-8">
                <StoreBadges placement="answer" />
            </div>
        </section>
    );
}
