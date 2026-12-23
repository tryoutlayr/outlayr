import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as Schema from "effect/Schema";

import { productNewsEmail } from "../src/emails/product-news";
import { LANGUAGES } from "../src/language";
import type { Language } from "../src/language";

const Copy = Schema.String.check(Schema.isPattern(/\S/));
const HttpsUrl = Schema.String.check(Schema.isPattern(/^https:\/\/\S+$/));
const Pixels = Schema.Int.check(Schema.isGreaterThan(0));
const Content = Schema.Struct({
    action: Schema.Struct({ href: HttpsUrl, label: Copy }),
    headline: Schema.Tuple([Copy, Copy]),
    image: Schema.optional(Schema.Struct({ alt: Copy, height: Pixels, src: HttpsUrl, width: Pixels })),
    items: Schema.optional(Schema.Array(Schema.Struct({ detail: Copy, title: Copy }))),
    kind: Schema.Literals(["news", "tip"]),
    lead: Schema.Array(Copy).check(Schema.isMinLength(1)),
    preview: Copy,
    subject: Copy,
});
const Broadcast = Schema.Struct({
    en: Content,
    de: Content,
    es: Content,
    fr: Content,
    pt: Content,
});
// Gmail cuts a message at about 102 KB, which would hide the unsubscribe link.
const MAX_HTML_BYTES = 80_000;
const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Broadcast));

const [contentPath, outDir] = process.argv.slice(2);
if (contentPath === undefined || outDir === undefined) {
    console.error("Usage: broadcast.ts <content.json> <out dir>");
    process.exit(1);
}

let content: typeof Broadcast.Type;
try {
    content = decode(readFileSync(contentPath, "utf-8"));
} catch (error) {
    console.error(`Invalid content: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const subjects: Record<Language, string> = {
    en: content.en.subject,
    de: content.de.subject,
    es: content.es.subject,
    fr: content.fr.subject,
    pt: content.pt.subject,
};

for (const language of LANGUAGES) {
    const { subject, ...props } = content[language];
    const email = await productNewsEmail({ ...props, language, subject });
    if (Buffer.byteLength(email.html) > MAX_HTML_BYTES) {
        console.error(`${language}.html is over ${MAX_HTML_BYTES} bytes. Shorten it.`);
        process.exit(1);
    }
    writeFileSync(join(outDir, `${language}.html`), email.html);
    writeFileSync(join(outDir, `${language}.txt`), email.text);
}
writeFileSync(join(outDir, "subjects.json"), `${JSON.stringify(subjects, null, 2)}\n`);
