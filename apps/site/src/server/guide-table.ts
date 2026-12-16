import * as Schema from "effect/Schema";

// Field Kit emits a sparse grid. The top-left cell holds the corner heading.
const row = Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    cell1: Schema.optionalKey(Schema.String),
    cell2: Schema.optionalKey(Schema.String),
    cell3: Schema.optionalKey(Schema.String),
});

const guideTable = Schema.Record(Schema.String.check(Schema.isPattern(/^(?:header|row(?:[1-9]|10))$/u)), row);

export const decodeGuideTable = Schema.decodeUnknownOption(guideTable, { onExcessProperty: "error" });
