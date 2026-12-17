import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { Meta } from "@/data/app-meta-core";
import type { LogTip } from "@/data/app-meta-registry";
import type { Database } from "@/db/client";

import { createCommand } from "./atom-command";

export const markProTutorialDueCommand = createCommand({
    execute: Effect.fn("ShortFlow.markProTutorialDue")(function* markProTutorialDue(db: Database) {
        if ((yield* Meta.get(db, "onboardingArm")) !== "short") {
            return;
        }
        if (yield* Meta.get(db, "proTutorialSeen")) {
            return;
        }
        yield* Meta.set(db, "proTutorialDue", true);
    }),
    label: "short-flow:pro-tutorial-due",
});

export const openProTutorialCommand = createCommand({
    execute: Effect.fn("ShortFlow.openProTutorial")(function* openProTutorial(db: Database) {
        yield* Effect.all([Meta.set(db, "proTutorialDue", false), Meta.set(db, "proTutorialSeen", true)], {
            concurrency: "unbounded",
        });
    }),
    label: "short-flow:pro-tutorial-open",
});

export const recordTipsStart = Effect.fn("ShortFlow.recordTipsStart")(function* recordTipsStart(
    db: Database,
    source: "onboarding" | "form" | "voice"
) {
    if ((yield* Meta.get(db, "onboardingArm")) !== "short") {
        return;
    }
    if ((yield* Meta.get(db, "tipsStartedAt")) > 0) {
        return;
    }
    yield* Effect.all(
        [
            Meta.set(db, "tipsStartedAt", yield* Clock.currentTimeMillis),
            Meta.set(db, "tipsFirstDictated", source === "voice"),
        ],
        { concurrency: "unbounded" }
    );
});

export const markTipDoneCommand = createCommand({
    execute: Effect.fn("ShortFlow.markTipDone")(function* markTipDone(input: { db: Database; tip: LogTip }) {
        const done = yield* Meta.get(input.db, "tipsDone");
        if (done.includes(input.tip)) {
            return;
        }
        yield* Meta.set(input.db, "tipsDone", [...done, input.tip]);
    }),
    label: "short-flow:mark-tip-done",
});
