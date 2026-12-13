import { MERCHANT_CATALOG } from "@outlayr/money/merchant-catalog";
import { buildPatternIndex } from "@outlayr/money/pattern-index";

import type { TranslationKey } from "@/i18n/catalog";

type TagName<Key> = Key extends `merchantTag.${infer Tag}` ? Tag : never;

/** Stored in English; each one is translated under `merchantTag.<name>` when suggested. */
export type MerchantTag = TagName<TranslationKey>;

export interface MerchantEntry {
    readonly categoryName: string;
    readonly domain: string | null;
    /** A word too generic to match inside longer names. */
    readonly exact?: true;
    readonly id: string;
    /** The brand's own name, spelled and cased the way the brand spells it. */
    readonly label: string;
    readonly patterns: readonly string[];
    readonly tags: readonly MerchantTag[];
}

export const MERCHANTS: readonly MerchantEntry[] = MERCHANT_CATALOG;

export const MERCHANT_INDEX: ReadonlyMap<string, MerchantEntry> = buildPatternIndex(MERCHANTS);
