import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";

import { createCommand } from "./atom-command";

export const dismissRegularsOfferCommand = createCommand({
    execute: (db: Database) => Meta.set(db, "regularsOfferDismissed", true),
    label: "regulars-offer:dismiss",
});
