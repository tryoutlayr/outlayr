import { isPerson } from "@outlayr/money/account-kind";
import { roundMoney } from "@outlayr/money/round";

import type { AccountStep, CategoryStep, SettingStep, SetupStep } from "@/lib/cloud-ai";

import { pendingCategoryFor } from "./category-presets";
import type { PendingCategory } from "./category-presets";
import type { CategoryMeta } from "./insights";
import { minorUnitsFor } from "./money";
import { named } from "./ori-answer";
import type { MoneyProblem, OriAccount, OriMoneyLedger } from "./ori-money";
import { foldName, uniqueMatch } from "./voice-entry";

export type OriSetting = SettingStep["setting"];

/** Null for one this phone does not have. */
export type OriSettings = Readonly<Record<OriSetting, string | null>>;

export type SetupWrite =
    | {
          /** Below zero when it is owed. */
          balance: number;
          currency: string;
          do: "addAccount";
          kind: "asset" | "liability";
          name: string;
      }
    | { account: OriAccount; do: "archiveAccount" }
    | { account: OriAccount; do: "renameAccount"; name: string }
    | { category: PendingCategory; do: "addCategory"; income: boolean; parent: CategoryMeta | null }
    | { category: CategoryMeta; do: "renameCategory"; name: string }
    | { do: "setting"; setting: OriSetting; value: string; was: string };

export type SettingWrite = Extract<SetupWrite, { do: "setting" }>;

export type SetupRow = {
    choice: null;
    key: string;
    name: string;
    /** Named by the screen, in the words the settings use. */
    setting?: OriSetting;
} & ({ problem: MoneyProblem; write: null } | { problem: null; write: SetupWrite });

export interface OriSetupLedger extends Pick<OriMoneyLedger, "accounts" | "categoriesById" | "currency"> {
    settings: OriSettings;
}

const openBanks = ({ accounts }: OriSetupLedger) =>
    accounts.filter((account) => account.archivedAt === null && !isPerson(account));

/** Archived ones too: bringing one back would leave two with the same name. */
const accountsCalled = (name: string, { accounts }: OriSetupLedger) =>
    named(
        name,
        accounts.filter((account) => !isPerson(account))
    );

const categoriesCalled = (name: string, income: boolean, { categoriesById }: OriSetupLedger) =>
    named(
        name,
        [...categoriesById.values()].filter((category) => category.income === income)
    );

function accountChange(step: AccountStep, ledger: OriSetupLedger): MoneyProblem | SetupWrite {
    if (step.how === "add") {
        const name = step.name ?? "";
        const currency = step.currency ?? ledger.currency;
        const balance = roundMoney(step.amount ?? 0, minorUnitsFor(currency));
        if (accountsCalled(name, ledger).length > 0) {
            return { kind: "nameTaken" };
        }
        return {
            balance: step.isCredit && balance !== 0 ? -balance : balance,
            currency,
            do: "addAccount",
            kind: step.isCredit ? "liability" : "asset",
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

function categoryChange(step: CategoryStep, ledger: OriSetupLedger): MoneyProblem | SetupWrite {
    const { income, matching, name, parentName } = step;
    const taken = categoriesCalled(name, income, ledger);
    if (step.how === "add") {
        const parent = uniqueMatch(
            [...ledger.categoriesById.values()].filter((row) => row.income === income && row.parentId === null),
            parentName,
            (row) => row.name,
            { loose: true }
        );
        if (parentName !== null && parent === null) {
            return { kind: "unknownCategory", name: parentName };
        }
        return taken.length > 0
            ? { kind: "nameTaken" }
            : { category: pendingCategoryFor(name, null), do: "addCategory", income, parent };
    }
    // Whether it is for income is a guess of the model's when only the name was said.
    const wanted = matching ?? "";
    const all = [...ledger.categoriesById.values()];
    const sameSide = all.filter((row) => row.income === income);
    const category =
        uniqueMatch(sameSide, wanted, (row) => row.name, { loose: true }) ??
        uniqueMatch(all, wanted, (row) => row.name, { loose: true });
    if (category === null) {
        return { kind: "unknownCategory", name: wanted };
    }
    if (name === category.name) {
        return { kind: "same" };
    }
    return categoriesCalled(name, category.income, ledger).some(({ id }) => id !== category.id)
        ? { kind: "nameTaken" }
        : { category, do: "renameCategory", name };
}

/** Alerts can be on here and still blocked by the system, so asking for them again asks the system. */
const asksAgain = (step: SettingStep) => step.setting === "budgetAlerts" && step.value === "on";

function settingChange(step: SettingStep, { settings }: OriSetupLedger): MoneyProblem | SetupWrite {
    const was = settings[step.setting];
    if (was === null) {
        return { kind: "notHere" };
    }
    return was === step.value && !asksAgain(step)
        ? { kind: "same" }
        : { do: "setting", setting: step.setting, value: step.value, was };
}

function changeFor(step: SetupStep, ledger: OriSetupLedger) {
    if (step.do === "account") {
        return accountChange(step, ledger);
    }
    return step.do === "category" ? categoryChange(step, ledger) : settingChange(step, ledger);
}

export function setupRow(step: SetupStep, ledger: OriSetupLedger): SetupRow {
    const name = step.do === "setting" ? "" : (step.matching ?? step.name ?? "");
    const base = {
        choice: null,
        // Said twice, the last one is the one they want.
        key: step.do === "setting" ? `setting:${step.setting}` : `${step.do}:${foldName(name)}`,
        name,
        ...(step.do === "setting" ? { setting: step.setting } : null),
    };
    const change = changeFor(step, ledger);
    return "do" in change ? { ...base, problem: null, write: change } : { ...base, problem: change, write: null };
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
            return (parent === null || same(parent)) && categoriesCalled(category.name, income, ledger).length === 0;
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
