import type { ReactNode } from "react";

import type { AnswerItem } from "@/components/answer-hub";
import { Article, Prose, Questions } from "@/components/answers/article";
import type { Copy } from "@/lib/copy";
import { useCopy } from "@/lib/copy";
import type { TieredLink } from "@/lib/tiered-links";

export type ToolSlug = keyof Copy<"tools">["pages"];

export function ToolView({
    cards,
    children,
    links,
    live,
    page,
}: {
    cards: readonly AnswerItem[];
    children?: ReactNode;
    links: readonly TieredLink[];
    live: { description: string; title: string } | null;
    page: Copy<"tools">["pages"][ToolSlug];
}) {
    const { labels } = useCopy("tools");
    const { labels: answers } = useCopy("answers");
    return (
        <Article
            badges={false}
            cards={cards}
            hub="/tools"
            lead={live?.description ?? page.lead}
            links={links}
            sections={[
                {
                    body: <Prose page="/tools" paragraphs={page.method} />,
                    id: "method",
                    title: labels.method,
                },
                { body: <Questions items={page.faq} />, id: "questions", title: answers.questions },
            ]}
            title={page.title}
        >
            <div className="ph-no-capture">{children}</div>
        </Article>
    );
}
