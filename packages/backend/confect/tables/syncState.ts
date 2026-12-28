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
        /** How far each device's clock is from the server's, to age the rows it wrote. */
        clocks: Schema.optional(Schema.Array(Schema.Struct({ deviceId: Schema.String, skew: Schema.Number }))),
        /** Who wrote what an erase took. Any other device has a ledger of its own to bring. */
        erasedDevices: Schema.optional(Schema.Array(Schema.String)),
        /** On the server's clock. Rows written before it are gone for good, and one that still arrives is refused. */
        erasedAt: Schema.optional(Schema.Number),
        /** `clocks` and `nextSeq` as they were when the erase got here, to tell and age what there was by then. */
        erasedClocks: Schema.optional(Schema.Array(Schema.Struct({ deviceId: Schema.String, skew: Schema.Number }))),
        erasedThrough: Schema.optional(Schema.Number),
        nextSeq: Schema.Number,
        userId: Schema.String,
    })
).index("by_user", ["userId"]);
