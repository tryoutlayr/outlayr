import type { ObjectEvent } from "@outlayr/ai/generate";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { partialDraft, stepDraft } from "../voiceEntry";
import type { ModelOutput } from "../voiceEntry";
import type { LedgerContext } from "./ledgerPrompt";
import { changeNamer, nameAnswer } from "./oriChanges";
import type { OriHistory } from "./oriHistory";
import type { OriChange } from "./oriMessage";
import { MAX_STEPS } from "./voiceDraft";
import type { ProposedDraft } from "./voiceDraft";
import { normalizePlan } from "./voicePlan";
import { StepOutput } from "./voiceStep";

const decodeSteps = Schema.decodeUnknownOption(Schema.Array(StepOutput));

/** What the model has to finish before a value of the draft stops changing. */
const SOURCES = new Map<string, readonly (keyof ModelOutput)[]>([
    ["amount", ["amount", "currency"]],
    // The parent decides where a name lands, and it may never come. `recurrence` always does, right after it.
    ["categoryName", ["categoryName", "recurrence"]],
    ["fromAccountName", ["accountName"]],
    ["income", ["kind"]],
    ["parentCategoryName", ["recurrence"]],
]);

const member = (key: string, value: Schema.Json) => `${JSON.stringify(key)}:${JSON.stringify(value)}`;

/**
 * Turns what the model writes into the answer the chat holds. `write` gives JSON that only ever grows: each change
 * passes the same checks as in the finished answer, and goes out once nothing the model writes later can alter it.
 */
export function answerWriter(context: LedgerContext, sentence: string, history: OriHistory, newId: () => string) {
    const { previous, shown } = history;
    const sent: OriChange[] = [];
    const written = new Set<string>();
    let corrects = false;
    let draftId: string | undefined;
    let stopped = false;
    let name: ReturnType<typeof changeNamer> | undefined;

    const writePlan = (plan: Schema.Json | undefined) => {
        const sealed = Option.getOrElse(decodeSteps(plan), () => []).slice(0, MAX_STEPS);
        name ??= changeNamer(corrects ? shown.changes : [], newId);
        const before = sent.length;
        for (const step of sealed.slice(before)) {
            const read = normalizePlan([step], context, (entry) => stepDraft(entry, context));
            // One step that cannot be told turns the whole plan down, so nothing after it is worth showing.
            if (read === null) {
                stopped = true;
                break;
            }
            sent.push(...read.map(name));
        }
        const fresh = sent.slice(before).map((change) => JSON.stringify(change));
        return fresh.length === 0 ? "" : `${before === 0 ? '{"changes":[' : ","}${fresh.join(",")}`;
    };

    const writeDraft = (fields: Schema.JsonObject) => {
        const draft = partialDraft(fields, context, sentence, previous?.draft)?.draft ?? null;
        const settled = Object.entries(draft ?? {}).filter(
            ([key]) => !written.has(key) && (SOURCES.get(key) ?? [key]).every((source) => Object.hasOwn(fields, source))
        );
        if (settled.length === 0) {
            return "";
        }
        let opening = ",";
        if (draftId === undefined) {
            draftId = newId();
            const replaces = corrects ? shown.draftId : undefined;
            const names = { draftId, ...(replaces !== undefined && { draftReplaces: replaces }) };
            opening = `{${Object.entries(names)
                .map(([key, value]) => member(key, value))
                .join(",")},"draft":{`;
        }
        for (const [key] of settled) {
            written.add(key);
        }
        return opening + settled.map(([key, value]) => member(key, value)).join(",");
    };

    return {
        finish: (proposed: ProposedDraft) => nameAnswer(proposed, shown, { changes: sent, corrects, draftId }, newId),
        write({ fields, items }: Extract<ObjectEvent<ModelOutput>, { type: "fields" }>) {
            if (stopped) {
                return "";
            }
            corrects = fields["correction"] === true;
            return fields["found"] === false ? writePlan(items["plan"]) : writeDraft(fields);
        },
    };
}
