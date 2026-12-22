import { knowledgeKey, merchantKey } from "@outlayr/money/merchant-key";
import * as Effect from "effect/Effect";

import type { MerchantRulesDoc, TransactionsDoc } from "../_generated/docs";
import { DatabaseReader } from "../_generated/services";
import merchantRulesTable from "../_generated/tables/merchantRules";

export const merchantRuleView = (row: MerchantRulesDoc) => ({
    categoryId: row.categoryId,
    currency: row.currency,
    descriptor: row.descriptor,
    displayName: row.displayName,
    id: row._id,
    icon: row.icon ?? null,
    imageKey: row.imageKey ?? null,
    match: merchantKey(row.descriptor),
});

export type MerchantLook = Pick<TransactionsDoc, "customColor" | "emoji" | "icon" | "imageColor" | "imageKey">;

type RuleArtwork = Pick<MerchantRulesDoc, "icon" | "imageKey">;

export const ruleLook = (rule: RuleArtwork | null): MerchantLook => ({
    customColor: null,
    emoji: null,
    icon: rule?.icon ?? null,
    imageColor: null,
    imageKey: rule?.imageKey ?? null,
});

/** A rule's own artwork wins; a rule without any leaves the look its entries already carry. */
export const merchantLook = (row: MerchantLook, rule: RuleArtwork | null): MerchantLook =>
    rule?.icon != null || rule?.imageKey != null
        ? ruleLook(rule)
        : {
              customColor: row.customColor,
              emoji: row.emoji,
              icon: row.icon,
              imageColor: row.imageColor,
              imageKey: row.imageKey,
          };

export const artworkOf = ({ emoji, icon, imageKey }: MerchantLook) => ({ emoji, icon, imageKey });

export const hasArtwork = (look: Pick<MerchantLook, "emoji" | "icon" | "imageKey">) =>
    look.emoji !== null || look.icon !== null || look.imageKey !== null;

export const findMerchantRule = Effect.fn("MerchantRules.find")(function* findMerchantRule(
    userId: string,
    descriptor: string,
    currency?: string
) {
    const reader = yield* DatabaseReader;
    const find = (code?: string) =>
        reader
            .table(merchantRulesTable)
            .get("by_userId_and_key", userId, knowledgeKey(descriptor, code))
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
    if (currency !== undefined) {
        const specific = yield* find(currency);
        if (specific !== null) {
            return specific;
        }
    }
    return yield* find();
});
