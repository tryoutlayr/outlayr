import * as Schema from "effect/Schema";

import type { MerchantKnowledgeDoc } from "./_generated/docs";
import { WEB_TTL_MS } from "./lib/merchantTrust";

export const MAX_KEYS = 5;

export const KnowledgeSource = Schema.Literals(["model", "user", "web"]);

export function sourceOf(row: MerchantKnowledgeDoc): typeof KnowledgeSource.Type {
    return row.source ?? "web";
}

/** The primary subtag, so es-VE and es-ES share tags. */
export function tagLanguage(locale: string | undefined): string | undefined {
    return locale?.split("-")[0]?.toLowerCase();
}

export function expiresAt(row: MerchantKnowledgeDoc): number {
    return row.expiresAt ?? row.resolvedAt + WEB_TTL_MS;
}
