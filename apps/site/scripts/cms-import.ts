import { globSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";

import { LANGUAGES, isSiteLocale } from "@outlayr/shared/i18n";
import { parse } from "yaml";

import seed from "../seed/seed.json" with { type: "json" };
import { convert, translations } from "./cms-content";
import type { Source } from "./cms-content";
import { schemas } from "./cms-schemas";

const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/u;
const placeholder = /\{\{([\w.-]+)\}\}/gu;
const pages = new Map<string, Source[]>();
const errors: string[] = [];

function read(file: string) {
    const [, collection, folder] = file.split("/");
    const slug = basename(file, extname(file));
    const locale = collection === "snippets" ? slug : folder;
    if (!collection || !isSiteLocale(locale)) {
        throw new Error("Invalid collection or locale");
    }
    const entries = pages.get(collection) ?? [];
    pages.set(collection, entries);
    const source = readFileSync(file, "utf-8");
    const snippets = schemas.snippets.parse(parse(readFileSync(`content/snippets/${locale}.yaml`, "utf-8")));
    if (collection === "snippets") {
        entries.push({
            locale,
            slug: "site",
            data: {
                name: "Site",
                value: LANGUAGES[locale].name,
                items: Object.entries(snippets).map(([name, value]) => ({ name, value })),
            },
        });
        return;
    }
    const match = file.endsWith(".mdx") ? frontmatter.exec(source) : null;
    const raw: unknown = parse(match?.[1] ?? source);
    const data = convert(collection, slug, locale, raw, match ? source.slice(match[0].length) : undefined);
    const expand = (text: string) =>
        text.replaceAll(placeholder, (_, key: string) => {
            const value = snippets[key];
            if (value === undefined) {
                throw new Error(`Missing snippet ${key}`);
            }
            return value;
        });
    expand(JSON.stringify(data));
    const title = expand(("meta_title" in data ? data.meta_title : undefined) ?? data.title);
    const description = expand(data.description);
    if (title.length > 65) {
        errors.push(`${file}: title is ${title.length} characters: ${title}`);
    }
    if (description.length > 165) {
        errors.push(`${file}: description is ${description.length} characters: ${description}`);
    }
    const { answerLinks }: { answerLinks: Record<string, Record<string, string>> } = JSON.parse(
        readFileSync(`src/i18n/${locale}/site.json`, "utf-8")
    );
    entries.push({ locale, slug, data: { ...data, link_label: answerLinks[collection]?.[slug] } });
}

for (const file of globSync("content/**/*.{mdx,yaml}").toSorted()) {
    try {
        read(file);
    } catch (error) {
        errors.push(`${file}: ${String(error)}`);
    }
}
if (errors.length) {
    throw new Error(errors.join("\n"));
}
const content = Object.fromEntries(
    [...pages].map(([collection, entries]) => [collection, translations(collection, entries)])
);
writeFileSync("seed/.content.json", JSON.stringify({ ...seed, settings: undefined, content }));
