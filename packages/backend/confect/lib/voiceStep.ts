import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { MAX_NAME_LENGTH, pickKnown, trimTo } from "./ledgerPrompt";
import type { LedgerContext } from "./ledgerPrompt";
import { MAX_AMOUNT } from "./sanitizeLimits";
import { ENTRY_KINDS, ENTRY_PICKS, MONEY_KINDS, RecurrenceUnit, SETUP_KINDS } from "./voiceDraft";
import type { VoiceRecurrence } from "./voiceDraft";
import { normalizePeriod } from "./voiceQuestion";
import type { QuestionPeriod } from "./voiceQuestion";

const FIND_FIELDS = ["accountName", "amount", "categoryName", "matching", "period"] as const;

const SET_FIELDS = [
    "accountName",
    "amount",
    "brand",
    "categoryName",
    "count",
    "currency",
    "date",
    "days",
    "details",
    "domain",
    "each",
    "merchant",
    "recurrence",
    "screen",
    "setting",
    "toAccountName",
    "topic",
    "upfront",
    "value",
] as const;

/**
 * Pairs, not one optional key per field: the provider compiles the whole answer into a grammar and refuses it once it
 * holds too many of those.
 */
export const StepOutput = Schema.Struct({
    do: Schema.Literals(["add", "archive", "delete", "edit"]),
    kind: Schema.Literals([...ENTRY_KINDS, ...MONEY_KINDS, ...SETUP_KINDS]),
    pick: Schema.Literals(ENTRY_PICKS),
    find: Schema.Array(Schema.Struct({ field: Schema.Literals(FIND_FIELDS), value: Schema.String })),
    set: Schema.Array(Schema.Struct({ field: Schema.Literals(SET_FIELDS), value: Schema.String })),
});

export type StepOutput = typeof StepOutput.Type;

type EntryKind = (typeof ENTRY_KINDS)[number];

export type EntryStepOutput = StepOutput & { kind: EntryKind };

type SetupKind = (typeof SETUP_KINDS)[number];

export type SetupStepOutput = StepOutput & { kind: SetupKind };

export type MoneyStepOutput = StepOutput & { kind: Exclude<StepOutput["kind"], EntryKind | SetupKind> };

export const isEntryStep = (step: StepOutput): step is EntryStepOutput =>
    ENTRY_KINDS.some((kind) => kind === step.kind);

export const isSetupStep = (step: StepOutput): step is SetupStepOutput =>
    SETUP_KINDS.some((kind) => kind === step.kind);

export const isMoneyStep = (step: StepOutput): step is MoneyStepOutput => !(isEntryStep(step) || isSetupStep(step));

export type SetField = (typeof SET_FIELDS)[number];

type Said<Field extends string> = Partial<Record<Field, string>>;

/** A field said twice, or with nothing in it, was not understood. */
export const isReadable = (pairs: readonly { field: string; value: string }[]) =>
    new Set(pairs.map(({ field }) => field)).size === pairs.length && pairs.every(({ value }) => value.trim() !== "");

export const saidIn = <Field extends string>(pairs: readonly { field: Field; value: string }[]) =>
    // SAFETY: the keys come from `Field` alone, which `fromEntries` widens to string.
    Object.fromEntries(
        pairs.filter(({ value }) => value.trim() !== "").map(({ field, value }) => [field, value])
    ) as Said<Field>;

export const everyCategory = ({ categoryTree }: LedgerContext) =>
    categoryTree.flatMap((branch) => [branch.name, ...branch.children]);

export const name = (value: string | undefined) => trimTo(value, MAX_NAME_LENGTH);

export const known = (value: string | undefined, names: readonly string[], loose = false) =>
    pickKnown(value ?? null, names, { loose }) ?? name(value);

export function amountOf(value: string | undefined): number | null {
    const amount = Number(value ?? Number.NaN);
    return amount > 0 && amount <= MAX_AMOUNT ? amount : null;
}

const CALENDAR_PERIOD = /^(day|week|month|year) (-?\d{1,3})$/u;
const DAY_RANGE = /^(\S+) (\S+)$/u;
const RECURRENCE = /^(\d{1,2}) (day|week|month|year)s?$/u;

const unitOf = Schema.decodeUnknownOption(RecurrenceUnit);

export function periodOf(value: string | undefined, today: string): QuestionPeriod | null {
    const none = { from: "", offset: 0, to: "", unit: "none" as const };
    const [, spoken, offset] = CALENDAR_PERIOD.exec(value ?? "") ?? [];
    const unit = Option.getOrNull(unitOf(spoken));
    if (unit !== null) {
        const period = normalizePeriod({ ...none, offset: Number(offset), unit }, today);
        // Past its limits a question shows the nearest period it can. A change must not reach another one's entries.
        return period?.kind === "calendar" && period.offset === Number(offset) ? period : null;
    }
    const [, from = "", to = ""] = DAY_RANGE.exec(value ?? "") ?? [];
    return normalizePeriod({ ...none, from, to }, today);
}

export function recurrenceOf(value: string | undefined): VoiceRecurrence | null {
    const [, every, spoken] = RECURRENCE.exec(value ?? "") ?? [];
    const unit = Option.getOrNull(unitOf(spoken));
    return unit === null ? null : { every: Number(every), unit };
}

export const pairs = <Field extends string>(fields: Record<Field, number | string | null>) =>
    Object.entries(fields)
        .filter(([, value]) => value !== null && value !== "")
        .map(([field, value]) => ({ field, value: String(value) }));
