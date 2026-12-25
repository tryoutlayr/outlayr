import { LocalizedLink } from "@/components/localized-link";
import { Page } from "@/components/page";
import { StoreBadges } from "@/components/store-badges";
import type { AnswerPage } from "@/lib/answers";
import { useCopy } from "@/lib/copy";

import { GetOutlayr } from "./get-outlayr";

const LABEL = "text-muted font-mono text-xs";

export function CountriesHub({ rows }: { rows: readonly AnswerPage<"countries">[] }) {
    const { hub } = useCopy("countries");
    return (
        <Page lead={hub.lead} title={hub.title}>
            <div className="mt-10 delay-300" data-reveal>
                <StoreBadges placement="intro" />
            </div>

            <div className="mt-16 overflow-x-auto" data-reveal>
                <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                        <tr className="border-border border-t">
                            <th className={`${LABEL} py-3 pr-6 font-normal`} scope="col">
                                {hub.columns.country}
                            </th>
                            <th className={`${LABEL} py-3 pr-6 font-normal`} scope="col">
                                {hub.columns.currencies}
                            </th>
                            <th className={`${LABEL} py-3 pr-6 font-normal`} scope="col">
                                {hub.columns.rates}
                            </th>
                            <th className={`${LABEL} py-3 font-normal`} scope="col">
                                {hub.columns.installments}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(({ country, slug, summary }) => (
                            <tr className="border-border border-b align-top" key={slug}>
                                <th className="py-4 pr-6 font-semibold" scope="row">
                                    <LocalizedLink
                                        className="fluid hover:text-foreground underline underline-offset-4"
                                        to={`/countries/${slug}`}
                                    >
                                        {country}
                                    </LocalizedLink>
                                </th>
                                <td className="text-muted py-4 pr-6">{summary.currencies}</td>
                                <td className="text-muted py-4 pr-6">{summary.rates}</td>
                                <td className="text-muted py-4">{summary.installments}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <GetOutlayr />
        </Page>
    );
}
