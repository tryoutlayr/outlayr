import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";

import { createCommand } from "./atom-command";

export const dismissFirstWeekCommand = createCommand({
    execute: (db: Database) => Meta.set(db, "firstWeekDismissed", true),
    label: "first-week:dismiss",
});
