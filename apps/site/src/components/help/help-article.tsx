import type { AnswerItem } from "@/components/answer-hub";
import { Article, DELAYS, Prose, Questions } from "@/components/answers/article";
import type { ArticleSection } from "@/components/answers/article";
import type { AnswerPage } from "@/lib/answers";
import { useCopy } from "@/lib/copy";
import type { TieredLink } from "@/lib/tiered-links";

export function HelpArticle({
    cards,
    links,
    page,
}: {
    cards: readonly AnswerItem[];
    links: readonly TieredLink[];
    page: AnswerPage<"help">;
}) {
    const { labels } = useCopy("answers");
    const sections: ArticleSection[] = page.steps.map((group) => ({
        body: (
            <ol className="mt-8 flex flex-col gap-4">
                {group.items.map((step, index) => (
                    <li
                        className={`bg-surface flex gap-6 rounded-3xl p-6 md:gap-8 md:p-8 ${DELAYS[index] ?? ""}`}
                        data-reveal
                        key={`${group.id}-${index}`}
                    >
                        <span aria-hidden="true" className="text-tint w-6 shrink-0 pt-0.5 font-mono text-sm">
                            {String(index + 1).padStart(2, "0")}
                        </span>
                        <p className="max-w-xl">{step}</p>
                    </li>
                ))}
            </ol>
        ),
        id: group.id,
        title: group.title,
    }));
    for (const section of page.more) {
        sections.push({
            body: <Prose page={`/help/${page.slug}`} paragraphs={section.body} />,
            id: section.id,
            title: section.title,
        });
    }
    if (page.faq.length > 0) {
        sections.push({ body: <Questions items={page.faq} />, id: "questions", title: labels.questions });
    }
    return (
        <Article
            cards={cards}
            dated={{ day: page.updated, label: "updatedOn" }}
            hub="/help"
            lead={page.lead}
            links={links}
            sections={sections}
            title={page.title}
        />
    );
}
