import { render } from "@react-email/render";
import { Fragment } from "react";
import type { ReactElement, ReactNode } from "react";

import type { Language } from "./language";
import { Button, Facts, Greeting, Headline, ItemList, Layout, Paragraph } from "./layout";

export interface NoteItem {
    detail?: string;
    label: string;
}

export interface NoteSection {
    intro: ReactNode;
    items: readonly NoteItem[];
    link?: { href: string; label: string };
}

export interface NoteProps {
    after: string;
    eyebrow: string;
    facts: readonly (readonly [string, string])[];
    footer: ReactNode;
    headline: readonly [string, string];
    language: Language;
    lead?: ReactNode | readonly ReactNode[];
    preview: string;
    sections: readonly NoteSection[];
}

export function Note({ after, eyebrow, facts, footer, headline, language, lead, preview, sections }: NoteProps) {
    const leadLines = lead === undefined ? [] : [lead].flat();
    return (
        <Layout eyebrow={eyebrow} footer={footer} language={language} preview={preview}>
            <Greeting language={language} />
            <Headline parts={headline} />
            {leadLines.map((line, index) => (
                <Paragraph key={index}>{line}</Paragraph>
            ))}
            <Facts rows={facts} />
            {sections.map(({ intro, items, link }, index) => (
                <Fragment key={index}>
                    <Paragraph>{intro}</Paragraph>
                    <ItemList items={items} />
                    {link ? <Button href={link.href} label={link.label} style={{ margin: "0 0 16px" }} /> : null}
                </Fragment>
            ))}
            <Paragraph style={{ marginBottom: 0 }}>{after}</Paragraph>
        </Layout>
    );
}

export interface Email {
    html: string;
    subject: string;
    text: string;
}

export const renderEmail = async (subject: string, element: ReactElement): Promise<Email> => ({
    html: await render(element),
    subject,
    text: await render(element, {
        htmlToTextOptions: {
            selectors: [{ format: "anchor", options: { ignoreHref: true }, selector: "a[data-skip-href-in-text]" }],
        },
        plainText: true,
    }),
});
