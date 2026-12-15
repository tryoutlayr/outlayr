import { glob, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { AstroIntegration } from "astro";

import { FILE_CACHE, RSS_HEADERS, SECURITY_HEADERS } from "../src/server/headers";

// Google cuts snippets by width, not count; these limits keep most results whole.
const TITLE_MAX = 65;
const DESCRIPTION_MAX = 165;
const TITLE = /<title>([^<]*)<\/title>/u;
const DESCRIPTION = /<meta content="([^"]*)" name="description"/u;
const ENTITY = /&(?:amp|quot|#39|lt|gt);/gu;
const ENTITIES: Record<string, string> = { "&#39;": "'", "&amp;": "&", "&gt;": ">", "&lt;": "<", "&quot;": '"' };

const text = (html: string, pattern: RegExp) =>
    html.match(pattern)?.[1]?.replaceAll(ENTITY, (entity) => ENTITIES[entity] ?? entity);

async function checkSnippets(client: string) {
    const long: string[] = [];
    for await (const file of glob("**/*.html", { cwd: client })) {
        const html = await readFile(path.join(client, file), "utf-8");
        const title = text(html, TITLE) ?? "";
        const description = text(html, DESCRIPTION) ?? "";
        if (title.length > TITLE_MAX) {
            long.push(`${file}: title is ${title.length} characters: ${title}`);
        }
        if (description.length > DESCRIPTION_MAX) {
            long.push(`${file}: description is ${description.length} characters: ${description}`);
        }
    }
    if (long.length > 0) {
        throw new Error(
            `Titles over ${TITLE_MAX} or descriptions over ${DESCRIPTION_MAX} characters:\n${long.join("\n")}`
        );
    }
}

function rule(pattern: string, headers: Record<string, string>) {
    return [pattern, ...Object.entries(headers).map(([key, value]) => `  ${key}: ${value}`)].join("\n");
}

export function buildOutput(): AstroIntegration {
    return {
        hooks: {
            "astro:build:done": async ({ dir }) => {
                const client = fileURLToPath(dir);
                const rules = [
                    rule("/*", SECURITY_HEADERS),
                    ...FILE_CACHE.map(([prefix, value]) => rule(`${prefix}*`, { "cache-control": value })),
                    rule("/blog/rss.xml", RSS_HEADERS),
                    rule("/:locale/blog/rss.xml", RSS_HEADERS),
                ];
                await checkSnippets(client);
                await writeFile(path.join(client, "_headers"), `${rules.join("\n")}\n`);
            },
        },
        name: "outlayr:build-output",
    };
}
