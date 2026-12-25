import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { PolicyNotice } from "./legal";

export default GroupSpec.make().addFunction(
    FunctionSpec.publicQuery({
        name: "notices",
        args: () => ({ seen: Schema.optional(Schema.Struct({ privacy: Schema.Number, terms: Schema.Number })) }),
        returns: () => Schema.Array(PolicyNotice),
    })
);
