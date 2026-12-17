import * as Schema from "effect/Schema";

import { Param } from "@/components/dashboard/search-params";

export const importSearch = Schema.toStandardSchemaV1(
    Schema.Struct({ from: Schema.optional(Param), kind: Schema.optional(Param), tab: Schema.optional(Param) })
);
