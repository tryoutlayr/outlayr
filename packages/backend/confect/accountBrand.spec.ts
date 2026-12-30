import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { AccountBrand } from "./lib/voiceDraft";

/** A privacy boundary: of the account, only the name of the company it is with leaves the phone. */
export const findArgs = {
    /** `AI_CONSENT_VERSION`; anything else reads the shared list but never reaches a provider. */
    aiConsent: Schema.optional(Schema.Number),
    /** The `company` of an account step, never the account's own name. */
    company: Schema.String,
    /** Dual-authority, as in `enrichment.suggest`: the synced setting has to agree, and `false` always blocks. */
    groundedLookup: Schema.Boolean,
    locale: Schema.optional(Schema.String),
    regionCode: Schema.optional(Schema.String),
    shareAnalytics: Schema.optional(Schema.Boolean),
};

export const FoundBrand = Schema.Struct({
    /** False when nobody looked, over a limit or a failure for example: a null brand then says nothing. */
    answered: Schema.Boolean,
    /** Null when there is no website anyone could confirm. */
    brand: Schema.NullOr(AccountBrand),
});

export default GroupSpec.make().addFunction(
    FunctionSpec.publicAction({ args: () => findArgs, name: "find", returns: () => FoundBrand })
);
