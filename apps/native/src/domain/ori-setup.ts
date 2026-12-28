import { isPerson } from "@outlayr/money/account-kind";
import { roundMoney } from "@outlayr/money/round";

import type { AccountStep, CategoryStep, SettingStep, SetupStep } from "@/lib/cloud-ai";

import { pendingCategoryFor } from "./category-presets";
import type { PendingCategory } from "./category-presets";
import type { CategoryMeta } from "./insights";
import { minorUnitsFor } from "./money";
import { named } from "./ori-answer";
import { brandOf, isHeardWrong, styledAs } from "./ori-brand";
import type { Brand } from "./ori-brand";
import type { MoneyProblem, OriAccount, OriMoneyLedger } from "./ori-money";
import { foldName, uniqueMatch } from "./voice-entry";

export type OriSetting = SettingStep["setting"];

/** Null for one this phone does not have. */
export type OriSettings = Readonly<Record<OriSetting, string | null>>;

export type SetupWrite =
    | {
          /** Below zero when it is owed. */
          balance: number;
          /** Null for a plain one. */
          brand: Brand | null;
          /** The company it is with, when its website had to be looked up. Null for a plain name. */
          company: string | null;
          currency: string;
          do: "addAccount";
          kind: "asset" | "liability";
          /** Only sounds like the name. Asked, and saved without it when nobody answers. */
          maybe: Brand | null;
          /** A yes to `maybe` corrects the name too. Not when the account was given a name of its own. */
          misheard: boolean;
          name: string;
      }
    | { account: OriAccount; do: "archiveAccount" }
    | { account: OriAccount; do: "renameAccount"; name: string }
    | { category: PendingCategory; do: "addCategory"; income: boolean; parent: CategoryMeta | null }
    | { category: CategoryMeta; do: "renameCategory"; name: string }
    | { do: "setting"; setting: OriSetting; value: string; was: string };

export type SettingWrite = Extract<SetupWrite, { do: "setting" }>;

export type SetupRow = {
    /** Two categories with one name, one for spending and one for income. */
    choice: string | null;
    key: string;
    name: string;
    /** Named by the screen, in the words the settings use. */
    setting?: OriSetting;
} & ({ problem: MoneyProblem; write: null } | { problem: null; write: SetupWrite });

export interface OriSetupLedger extends Pick<OriMoneyLedger, "accounts" | "categoriesById" | "currency"> {
    /** The built-in categories in use, which keep standing for their first name after a rename. */
    presets: readonly { income: boolean; name: string }[];
    settings: OriSettings;
}

const openBanks = ({ accounts }: OriSetupLedger) =>
    accounts.filter((account) => account.archivedAt === null && !isPerson(account));

/** Archived ones too: bringing one back would leave two with the same name. */
export const accountsCalled = (name: string, { accounts }: Pick<OriSetupLedger, "accounts">) =>
    named(
        name,
        accounts.filter((account) => !isPerson(account))
    );

const categoriesCalled = (name: string, income: boolean, { categoriesById }: OriSetupLedger) =>
    named(
        name,
        [...categoriesById.values()].filter((category) => category.income === income)
    );

/** A name that is not the company's was given on purpose, however close it is. The letters tell only without one. */
const isMisheard = (said: string, company: string | undefined, maybe: Brand) =>
    company === undefined ? isHeardWrong(said, maybe) : foldName(said) === foldName(company);

function accountChange(step: AccountStep, ledger: OriSetupLedger): MoneyProblem | SetupWrite {
    if (step.how === "add") {
        const said = step.name ?? "";
        const { maybe, sure: brand } = brandOf(step.company ?? said, step.brand);
        const name = brand === null ? said : styledAs(said, brand);
        const currency = step.currency ?? ledger.currency;
        const balance = roundMoney(step.amount ?? 0, minorUnitsFor(currency));
        if ([said, name].some((candidate) => accountsCalled(candidate, ledger).length > 0)) {
            return { kind: "nameTaken" };
        }
        return {
            balance: step.isCredit && balance !== 0 ? -balance : balance,
            brand,
            company: step.company ?? null,
            currency,
            do: "addAccount",
            kind: step.isCredit ? "liability" : "asset",
            maybe,
            misheard: maybe !== null && isMisheard(said, step.company, maybe),
            name,
        };
    }
    const matching = step.matching ?? "";
    const account = uniqueMatch(openBanks(ledger), matching, ({ name }) => name, { loose: true });
    if (account === null) {
        return { kind: "unknownAccount", name: matching };
    }
    if (step.how === "archive") {
        return { account, do: "archiveAccount" };
    }
    const name = step.name ?? "";
    if (name === account.name) {
        return { kind: "same" };
    }
    return accountsCalled(name, ledger).some(({ id }) => id !== account.id)
        ? { kind: "nameTaken" }
        : { account, do: "renameAccount", name };
}

const isTaken = (name: string, income: boolean, ledger: OriSetupLedger) =>
    categoriesCalled(name, income, ledger).length > 0 ||
    ledger.presets.some((preset) => preset.income === income && foldName(preset.name) === foldName(name));

function newCategory({ income, name, parentName }: CategoryStep, ledger: OriSetupLedger): MoneyProblem | SetupWrite {
    const parent = uniqueMatch(
        [...ledger.categoriesById.values()].filter((row) => row.income === income && row.parentId === null),
        parentName,
        (row) => row.name,
        { loose: true }
    );
    if (parentName !== null && parent === null) {
        return { kind: "unknownCategory", name: parentName };
    }
    return isTaken(name, income, ledger)
        ? { kind: "nameTaken" }
        : { category: pendingCategoryFor(name, null), do: "addCategory", income, parent };
}

function renamedCategory(category: CategoryMeta, name: string, ledger: OriSetupLedger): MoneyProblem | SetupWrite {
    if (name === category.name) {
        return { kind: "same" };
    }
    return categoriesCalled(name, category.income, ledger).some(({ id }) => id !== category.id)
        ? { kind: "nameTaken" }
        : { category, do: "renameCategory", name };
}

const SWITCH: ReadonlySet<string> = new Set(["off", "on"]);

/** Null takes any. */
const VALUES: Record<OriSetting, ReadonlySet<string> | null> = {
    budgetAlerts: SWITCH,
    currency: null,
    hideAmounts: SWITCH,
    reminders: SWITCH,
    theme: new Set(["dark", "light", "system"]),
};

/** Alerts can be on here and still blocked by the system, so asking for them again asks the system. */
const asksAgain = (step: SettingStep) => step.setting === "budgetAlerts" && step.value === "on";

function settingChange(step: SettingStep, { settings }: OriSetupLedger): MoneyProblem | SetupWrite {
    const was = settings[step.setting];
    // A newer server may know a value this build does not.
    const known = VALUES[step.setting]?.has(step.value) ?? true;
    if (was === null || !known) {
        return { kind: "notHere" };
    }
    return was === step.value && !asksAgain(step)
        ? { kind: "same" }
        : { do: "setting", setting: step.setting, value: step.value, was };
}

const rowOf = (base: Omit<SetupRow, "problem" | "write">, change: MoneyProblem | SetupWrite): SetupRow =>
    "do" in change ? { ...base, problem: null, write: change } : { ...base, problem: change, write: null };

export function setupRows(step: SetupStep, ledger: OriSetupLedger): SetupRow[] {
    if (step.do === "setting") {
        const { setting } = step;
        // Said twice, the last one is the one they want.
        return [rowOf({ choice: null, key: `setting:${setting}`, name: "", setting }, settingChange(step, ledger))];
    }
    const name = step.matching ?? step.name ?? "";
    const key = `${step.do}:${foldName(name)}`;
    const base = { choice: null, key, name };
    if (step.do === "account") {
        const change = accountChange(step, ledger);
        return [rowOf("do" in change && change.do === "addAccount" ? { ...base, name: change.name } : base, change)];
    }
    if (step.how === "add") {
        return [rowOf(base, newCategory(step, ledger))];
    }
    // Which side it is on is a guess of the model's, so two that share the name are both offered.
    const sides = [true, false].map((income) => categoriesCalled(name, income, ledger));
    const meant = sides.flat();
    if (meant.length === 0 || sides.some(({ length }) => length > 1)) {
        return [rowOf(base, { kind: "unknownCategory", name })];
    }
    const choice = meant.length > 1 ? key : null;
    return meant.map((category) =>
        rowOf(
            { choice, key: choice === null ? key : `${key}:${category.id}`, name: category.name ?? name },
            renamedCategory(category, step.name, ledger)
        )
    );
}

/** Whether everything the write was read from is still as it was. */
export function setupStillReads(write: SetupWrite, ledger: OriSetupLedger): boolean {
    const same = (was: CategoryMeta | OriAccount) => {
        const now = ledger.categoriesById.get(was.id) ?? ledger.accounts.find(({ id }) => id === was.id);
        return JSON.stringify(now) === JSON.stringify(was);
    };
    switch (write.do) {
        case "addAccount": {
            return accountsCalled(write.name, ledger).length === 0;
        }
        case "archiveAccount": {
            return same(write.account);
        }
        case "renameAccount": {
            const { account, name } = write;
            return same(account) && accountsCalled(name, ledger).every(({ id }) => id === account.id);
        }
        case "addCategory": {
            const { category, income, parent } = write;
            return (parent === null || same(parent)) && !isTaken(category.name, income, ledger);
        }
        case "renameCategory": {
            const { category, name } = write;
            return (
                same(category) && categoriesCalled(name, category.income, ledger).every(({ id }) => id === category.id)
            );
        }
        default: {
            return ledger.settings[write.setting] === write.was;
        }
    }
}

export const needsNotifications = ({ setting, value }: SettingWrite) =>
    value === "on" && (setting === "budgetAlerts" || setting === "reminders");
