import { Table } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "../_generated/id";

// A deleted chat whose rows are still being erased. It outlives a batch that failed, so a cron can pick it up.
export default Table.make(() => Schema.Struct({ chatId: Id("oriChats") }));
