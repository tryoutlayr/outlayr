import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { OpeningCell } from "../lib/openingCell";

export default Table.make(() =>
    Schema.Struct({
        accountProjection: Schema.optional(
            Schema.NullOr(
                Schema.Struct({
                    fallback: Schema.optional(Schema.Boolean),
                    cells: Schema.Array(OpeningCell),
                    openings: Schema.optional(
                        Schema.Array(
                            Schema.Struct({
                                since: Schema.Number,
                                cells: Schema.Array(OpeningCell),
                            })
                        )
                    ),
                    noEarlierTransfers: Schema.Boolean,
                    since: Schema.Number,
                    through: Schema.Number,
                })
            )
        ),
        cells: Schema.optional(
            Schema.Struct({
                building: Schema.Boolean,
                run: Schema.Number,
                version: Schema.Number,
                pending: Schema.optional(Schema.Number),
                pendingSince: Schema.optional(Schema.Number),
            })
        ),
        nextSeq: Schema.Number,
        userId: Schema.String,
    })
).index("by_user", ["userId"]);
