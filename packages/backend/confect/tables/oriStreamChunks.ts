import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

export default Table.make(() =>
    Schema.Struct({
        /** JSON text: Convex refuses the undefined fields and `$` keys a stream chunk can carry. */
        chunk: Schema.String,
        run: Id("oriStreamRuns"),
        seq: Schema.Number,
    })
).index("by_run_and_seq", ["run", "seq"]);
