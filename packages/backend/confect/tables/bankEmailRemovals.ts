import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

// A code whose address the provider still holds, after its user let go of it. It names nobody, so it may outlive the
// account, and it goes as soon as the provider confirms.
export default Table.make(() => Schema.Struct({ code: Schema.String }));
