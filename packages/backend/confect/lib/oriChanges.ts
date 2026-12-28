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
            return target(step.do, JSON.stringify(step.find));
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
    /** They were named as a correction of what is shown. */
    readonly corrects: boolean;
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
    // A list that turned out to hold all of the unsaved one replaces it, which only its end could tell.
    const names = corrects === sent.corrects ? sent.changes : [];
    const name = changeNamer(corrects ? unclaimed(shown.changes, names) : [], newId);
    return { ...proposed, changes: plan.map((step, at) => names[at] ?? name(step)) };
}

const unclaimed = (shown: readonly OriChange[], names: readonly OriChange[]) => {
    const taken = new Set(names.flatMap(({ id, replaces }) => [id, replaces]));
    return shown.filter(({ id }) => !taken.has(id));
};
