import { LANGUAGES } from "@outlayr/shared/i18n";

import type { AnswerItem } from "@/components/answer-hub";
import { Icon } from "@/components/icon";
import type { AnswerPage } from "@/lib/answers";
import { useCopy, useLocale } from "@/lib/copy";
import { longDate } from "@/lib/site";
import type { TieredLink } from "@/lib/tiered-links";

import { Article, CompareTable, DELAYS, FactList, Linked, Questions } from "./article";

export function Comparison({
    cards,
    links,
    page,
}: {
    cards: readonly AnswerItem[];
    links: readonly TieredLink[];
    page: AnswerPage<"compare">;
}) {
    const { labels } = useCopy("answers");
    const { locale } = useLocale();
    const { checked, exportsChecked, crosslink } = page;
    const path = `/compare/${page.slug}`;
    const sides = [
        { items: page.fit.outlayr, name: "Outlayr", tone: "text-tint" },
        { items: page.fit.rival, name: page.rival, tone: "text-muted" },
    ];
    return (
        <Article
            cards={cards}
            dated={{ day: checked, label: "checkedOn" }}
            hub="/compare"
            intro={
                <>
                    <p className="mt-4 max-w-[680px] text-lg delay-200 md:text-xl" data-reveal>
                        {page.verdict}
                    </p>
                    {crosslink ? (
                        <p className="text-muted mt-4 max-w-[680px] delay-200" data-reveal>
                            <Linked page={path} text={crosslink} />
                        </p>
                    ) : null}
                </>
            }
            lead={page.lead}
            links={links}
            sections={[
                {
                    body: (
                        <>
                            <CompareTable
                                columns={[
                                    { id: "outlayr", name: "Outlayr" },
                                    { id: "rival", muted: true, name: page.rival },
                                ]}
                                corner={labels.feature}
                                rows={[
                                    {
                                        cells: [page.bestFor.outlayr, page.bestFor.rival],
                                        id: "best-for",
                                        label: labels.bestFor,
                                        strong: true,
                                    },
                                    ...page.rows.map((row) => ({
                                        cells: [row.outlayr, row.rival],
                                        id: row.label,
                                        label: row.label,
                                    })),
                                ]}
                            />
                            <p className="text-muted mt-4 text-sm">
                                {labels.source({ name: page.rival })}{" "}
                                <a
                                    className="fluid text-foreground decoration-border hover:decoration-tint underline underline-offset-4"
                                    href={page.source}
                                >
                                    {page.site}
                                </a>
                                {labels.checked({ date: longDate(checked, LANGUAGES[locale].date) })}
                            </p>
                        </>
                    ),
                    id: "side-by-side",
                    title: labels.sideBySide({ name: page.rival }),
                },
                {
                    body: (
                        <div className="mt-8 grid gap-4 md:grid-cols-2">
                            {sides.map((side, index) => (
                                <div
                                    className={`bg-surface rounded-3xl p-6 md:p-8 ${DELAYS[index]}`}
                                    data-reveal
                                    key={side.name}
                                >
                                    <h3 className="text-xl font-semibold tracking-tight">
                                        {labels.fitHeading({ name: side.name })}
                                    </h3>
                                    <ul className="mt-6 flex flex-col gap-3">
                                        {side.items.map((item) => (
                                            <li className="flex gap-3" key={item}>
                                                <Icon className={`mt-1 shrink-0 ${side.tone}`} name="check" />
                                                {item}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    ),
                    id: "fit",
                    title: labels.fit,
                },
                {
                    body: (
                        <>
                            <FactList facts={page.moving} page={path} />
                            <p className="text-muted mt-4 text-sm">
                                {labels.exportsChecked({ date: longDate(exportsChecked, LANGUAGES[locale].date) })}
                            </p>
                        </>
                    ),
                    id: "moving",
                    title: labels.movingFrom({ name: page.rival }),
                },
                {
                    body: <Questions items={page.faq} />,
                    id: "questions",
                    title: labels.questions,
                },
            ]}
            title={page.title}
        />
    );
}
