import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";

import { createCommand } from "./atom-command";

export const startProSetupCommand = createCommand({
    execute: Effect.fn("ProSetup.start")(function* start(db: Database) {
        if ((yield* Meta.get(db, "proSetupStartedAt")) === 0) {
            yield* Meta.set(db, "proSetupStartedAt", yield* Clock.currentTimeMillis);
        }
    }),
    label: "pro-setup:start",
});
