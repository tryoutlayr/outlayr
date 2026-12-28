import * as Equal from "effect/Equal";

import type { OriAnswer, OriChange } from "./oriMessage";
import type { PlanStep, ProposedDraft } from "./voiceDraft";

/** What the person has in front of them, not saved or dropped yet. */
export interface ShownChanges {
    readonly changes: readonly OriChange[];
    readonly draftId?: string | undefined;
}

// The model may leave these out, or word them another way, when it repeats a step.
const GUESSED = new Set(["brand", "company"]);

const asSaid = (step: PlanStep) => Object.fromEntries(Object.entries(step).filter(([key]) => !GUESSED.has(key)));

/** What a step acts on, by its name last. Null when it was not named. */
const target = (...parts: readonly (boolean | string | null)[]) => {
    const name = parts.at(-1);
    return name === null || name === "" ? null : JSON.stringify(parts).toLowerCase();
};

function targetOf(step: PlanStep): string | null {
    switch (step.do) {
        case "add": {
            return step.draft.kind === "transfer"
                ? target(step.do, step.draft.fromAccountName, step.draft.toAccountName)
                : target(step.do, step.draft.income, step.draft.merchant);
        }
        case "edit":
        case "delete": {
            // The model words the dates of the same entry in more than one way.
            return target(step.do, step.find.matching ?? JSON.stringify(step.find));
        }
        case "budget": {
            return target(step.do, step.categoryName);
        }
        case "debt": {
            return target(step.do, step.verb, step.person);
        }
        case "goal": {
            return target(step.do, step.how, step.matching ?? step.name);
        }
        case "payday": {
            return target(step.do, step.name);
        }
        case "payment": {
            return target(step.do, step.matching);
        }
        case "account": {
            return target(step.do, step.how, step.isCredit, step.matching ?? step.name);
        }
        case "category": {
            return target(step.do, step.how, step.income, step.matching ?? step.name);
        }
        case "setting": {
            return target(step.do, step.setting);
        }
        default: {
            return step satisfies never;
        }
    }
}

/**
 * Names changes in the order they arrive. A correction repeats the whole plan, so a change it left alone keeps its
 * name, and one it reworded says whose place it takes.
 */
export function changeNamer(shown: readonly OriChange[], newId: () => string) {
    const left = [...shown];
    return (step: PlanStep): OriChange => {
        const same = left.findIndex((change) => Equal.equals(asSaid(change.step), asSaid(step)));
        if (same !== -1) {
            const [kept] = left.splice(same, 1);
            return { id: kept?.id ?? newId(), step };
        }
        const about = targetOf(step);
        const alike = about === null ? [] : left.filter((change) => targetOf(change.step) === about);
        const [before] = alike;
        if (before === undefined || alike.length > 1) {
            return { id: newId(), step };
        }
        left.splice(left.indexOf(before), 1);
        return { id: newId(), replaces: before.id, step };
    };
}

export interface NamedSoFar {
    /** Named against what is shown, before it was known whether the answer takes its place. */
    readonly changes: readonly OriChange[];
    readonly draftId?: string | undefined;
}

/** The finished answer, with the names its changes already went out under. */
export function nameAnswer(
    { plan, ...proposed }: ProposedDraft,
    shown: ShownChanges,
    sent: NamedSoFar,
    newId: () => string
): OriAnswer {
    const corrects = proposed.changed !== undefined;
    if (plan === undefined) {
        const draftReplaces = corrects ? shown.draftId : undefined;
        return proposed.draft === null
            ? proposed
            : { ...proposed, draftId: sent.draftId ?? newId(), ...(draftReplaces !== undefined && { draftReplaces }) };
    }
    if (corrects) {
        const name = changeNamer(unclaimed(shown.changes, sent.changes), newId);
        return { ...proposed, changes: plan.map((step, at) => sent.changes[at] ?? name(step)) };
    }
    // Only its end tells that a list is a new one. The shown changes stay as well, so it may not share their names.
    const before = new Set(shown.changes.map(({ id }) => id));
    const own = (change: OriChange | undefined) =>
        change !== undefined && change.replaces === undefined && !before.has(change.id) ? change : null;
    return { ...proposed, changes: plan.map((step, at) => own(sent.changes[at]) ?? { id: newId(), step }) };
}

const unclaimed = (shown: readonly OriChange[], names: readonly OriChange[]) => {
    const taken = new Set(names.flatMap(({ id, replaces }) => [id, replaces]));
    return shown.filter(({ id }) => !taken.has(id));
};

/** What a correction replaced or left out. A reply that corrects nothing leaves every change where it was. */
export function droppedBy({ changed, changes = [], draftId }: OriAnswer, shown: ShownChanges): readonly string[] {
    const kept = new Set([...changes.map(({ id }) => id), draftId]);
    const before = [...shown.changes.map(({ id }) => id), ...(shown.draftId === undefined ? [] : [shown.draftId])];
    return changed === undefined ? [] : before.filter((id) => !kept.has(id));
}
