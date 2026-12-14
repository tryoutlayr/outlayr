import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";

import { createCommand } from "./atom-command";

export const startProSetupCommand = createCommand({
    execute: Effect.fn("ProSetup.start")(function* start(db: Database) {
        yield* Meta.set(db, "proSetupStartedAt", Date.now());
    }),
    label: "pro-setup:start",
});
