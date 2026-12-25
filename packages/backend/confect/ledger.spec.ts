import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import exchangeRates from "./_generated/tables/exchangeRates";

export default GroupSpec.make().addFunction(
    FunctionSpec.publicQuery({
        args: () => ({}),
        name: "exchangeRates",
        returns: () => Schema.Array(exchangeRates.Doc),
    })
);
