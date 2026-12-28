import { defineActivityType } from "@tanstack/ai/client";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { PlanStep, ProposedDraft } from "./voiceDraft";

/** What Ori is doing, as a code the app words in the person's language. */
export const OriWorkContent = Schema.Struct({
    /** Only while looking one up. */
    company: Schema.optionalKey(Schema.String),
    stage: Schema.Literals(["received", "readingWords", "readingPhoto", "lookingUp", "preparing"]),
});

export type OriWorkContent = typeof OriWorkContent.Type;

export const oriWork = defineActivityType({
    activityType: "ori.work",
    contentSchema: Schema.toStandardSchemaV1(OriWorkContent),
});

export const OriChange = Schema.Struct({
    /** Made by the server. The same from the moment the change first arrives, through every reload. */
    id: Schema.String,
    /** The unsaved change this one takes the place of, only when that is certain. */
    replaces: Schema.optional(Schema.String),
    step: PlanStep,
});

export type OriChange = typeof OriChange.Type;

/**
 * An answer as the chat holds it. While it is being written, `changes` has only finished ones, which keep their order,
 * and `draft` only settled fields. Nothing may be saved before the answer is complete.
 */
export const OriAnswer = Schema.Struct({
    ...Struct.omit(ProposedDraft.fields, ["plan"]),
    changes: Schema.optional(Schema.Array(OriChange)),
    /** Names `draft`, as `id` and `replaces` do a change. */
    draftId: Schema.optional(Schema.String),
    draftReplaces: Schema.optional(Schema.String),
});

export type OriAnswer = typeof OriAnswer.Type;

/** The code of the error a message gets when its chat was deleted. The phone starts a new chat with the words. */
export const CHAT_GONE = "chatGone";
