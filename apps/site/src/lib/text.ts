import * as Schema from "effect/Schema";
import type { PortableTextBlock } from "emdash";
import type { PortableTextBlock as ConvertedBlock } from "emdash/client";
import GithubSlugger from "github-slugger";

const spans = Schema.decodeUnknownSync(Schema.Array(Schema.Struct({ text: Schema.String })));

export function paragraphText(block: PortableTextBlock | ConvertedBlock) {
    return spans(block.children)
        .map((span) => span.text)
        .join("");
}

const link = Schema.Struct({ _key: Schema.String, _type: Schema.Literal("link"), href: Schema.String });
const linkedSpans = Schema.decodeUnknownSync(
    Schema.Array(Schema.Struct({ marks: Schema.optional(Schema.Array(Schema.String)), text: Schema.String }))
);
const isLink = Schema.is(link);

/** Keeps links to the site's own pages as `[label](/path)`, which `Linked` renders. */
export function linkedText(block: PortableTextBlock) {
    const defs = Array.isArray(block.markDefs) ? block.markDefs.filter(isLink) : [];
    return linkedSpans(block.children)
        .map(({ marks, text }) => {
            const href = defs.find(({ _key }) => marks?.includes(_key))?.href;
            return href?.startsWith("/") && !href.startsWith("//") ? `[${text}](${href})` : text;
        })
        .join("");
}

export function headings(body: PortableTextBlock[]) {
    const slugger = new GithubSlugger();
    return body.flatMap((block) => {
        if (block.style !== "h2" && block.style !== "h3") {
            return [];
        }
        const title = paragraphText(block);
        return [{ style: block.style, id: slugger.slug(title), title, key: block._key }];
    });
}

const checkbox = Schema.Struct({ text: Schema.Literals(["[ ] ", "[x] ", "[X] "]) });
const isCheckbox = Schema.is(checkbox);

// EmDash stores GFM task markers in the first span of each bullet.
export function renderBlock(block: PortableTextBlock, anchors: Map<string, string>) {
    if (anchors.has(block._key)) {
        return { ...block, anchor: anchors.get(block._key) };
    }
    if (block.listItem === "bullet" && Array.isArray(block.children)) {
        const [marker, ...children] = block.children;
        if (isCheckbox(marker)) {
            return { ...block, children, checked: marker.text !== "[ ] " };
        }
    }
    return block;
}
