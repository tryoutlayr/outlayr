import type { SiteLocale } from "@outlayr/shared/i18n";
import { portableTextToMarkdown } from "emdash/client";

import type { Post as Entry } from "../../emdash-env";
import { collection } from "./cms";

const WHITESPACE = /\s+/u;
const WORDS_PER_MINUTE = 220;
export type Post = ReturnType<typeof postData>;

export function postData(entry: Entry) {
    const { title, lead, description, body, date, published, slug, faq, shipped } = entry;
    if (!slug) {
        throw new Error(`Missing slug for ${title}`);
    }
    const markdown = portableTextToMarkdown(body);
    return {
        title,
        lead,
        description,
        body,
        slug,
        date: date.slice(0, 10),
        published: published?.slice(0, 10),
        faq: faq ?? [],
        shipped: (shipped ?? []).map((item) => ({ ...item, date: item.date.slice(0, 10) })),
        figure: entry.figure_from_label
            ? {
                  from: { label: entry.figure_from_label, value: entry.figure_from_value ?? "" },
                  to: { label: entry.figure_to_label ?? "", value: entry.figure_to_value ?? "" },
              }
            : undefined,
        minutes: Math.max(1, Math.round(markdown.split(WHITESPACE).length / WORDS_PER_MINUTE)),
    };
}

export async function postsIn(locale: SiteLocale) {
    const entries = await collection("posts", locale);
    return entries.map(postData).toSorted((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

export function postDay(date: string): Date {
    return new Date(`${date}T00:00:00Z`);
}
