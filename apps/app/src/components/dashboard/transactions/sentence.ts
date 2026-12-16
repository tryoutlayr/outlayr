export type SentencePart = { kind: "slot"; slot: string } | { kind: "text"; text: string };

const SLOT = /^\{\{(\w+)\}\}$/u;

/** Splits a translated sentence around its named slots, keeping the locale's own word order. */
export function sentenceParts(template: string): SentencePart[] {
    return template
        .split(/(\{\{\w+\}\})/gu)
        .filter((part) => part !== "")
        .map((part): SentencePart => {
            const found = SLOT.exec(part);
            return found ? { kind: "slot", slot: found[1] ?? "" } : { kind: "text", text: part };
        });
}
