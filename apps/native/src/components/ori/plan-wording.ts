import { intervalPhrase } from "@/components/custom-schedule-sheet";
import { getAccountById } from "@/data/accounts-core";
import { getCategoryById } from "@/data/categories-core";
import type { Database } from "@/db/client";
import type { DebtVerb } from "@/domain/debts";
import type { MoneyWrite } from "@/domain/ori-money";
import { isEntryWrite, isSetupWrite } from "@/domain/ori-plan";
import type { EntryWrite, PlanProblem, PlanRow, PlanWrite, SavedOriItem } from "@/domain/ori-plan";
import type { OriSetting, SettingWrite, SetupWrite } from "@/domain/ori-setup";
import type { TranslateFn } from "@/i18n/context";
import { THEME_OPTIONS } from "@/theme/theme-preference";

import { scheduleLabel } from "./ori-card";

const PROBLEM_KEY = {
    addedByOthers: "log.delete.others",
    byHand: "voice.plan.problem.byHand",
    incomplete: "voice.plan.problem.incomplete",
    nameTaken: "voice.plan.problem.nameTaken",
    needsAccount: "voice.plan.problem.needsAccount",
    needsCategory: "voice.plan.problem.needsCategory",
    needsDate: "voice.plan.problem.needsDate",
    needsPro: "voice.plan.problem.needsPro",
    notFound: "voice.plan.problem.notFound",
    notHere: "voice.plan.problem.notHere",
    otherCurrency: "voice.plan.problem.otherCurrency",
    same: "voice.plan.problem.same",
    tooMany: "voice.plan.problem.tooMany",
    tooMuch: "voice.plan.problem.tooMuch",
    unknownAccount: "voice.plan.problem.unknownAccount",
    unknownCategory: "voice.plan.problem.unknownCategory",
    unknownPerson: "voice.plan.problem.unknownPerson",
} as const satisfies Record<PlanProblem["kind"], string>;

const VERB_KEY = {
    borrowed: "debts.verb.borrowed",
    gotPaidBack: "debts.action.gotPaidBack",
    lent: "debts.verb.lent",
    paidBack: "voice.plan.paidBack",
} as const satisfies Record<DebtVerb, string>;

const CREDIT_KEY = { borrowed: "voice.plan.boughtOnCredit", lent: "debts.verb.soldOnCredit" } as const;

const SETTING_KEY = {
    budgetAlerts: "settings.notifications.budgetToggle",
    currency: "settings.row.currency",
    hideAmounts: "log.amounts.hide",
    reminders: "settings.notifications.toggle",
    theme: "settings.section.appearance",
} as const satisfies Record<OriSetting, string>;

export interface PlanWording {
    dayOf: (date: Date) => string;
    db: Database;
    /** Said on a row only when the plan does other things too. */
    deletes: boolean;
    t: TranslateFn;
}

export function problemText(problem: PlanProblem, t: TranslateFn): string {
    return "name" in problem ? t(PROBLEM_KEY[problem.kind], { name: problem.name }) : t(PROBLEM_KEY[problem.kind]);
}

/** What the row is called when nothing in it has a name of its own. */
export function rowName({ name, payday, setting, write }: PlanRow, t: TranslateFn): string {
    if (name !== "") {
        return name;
    }
    if (setting !== undefined) {
        return t(SETTING_KEY[setting]);
    }
    if (write?.do === "budget" || write?.do === "removeBudget") {
        return t("balances.add.overallLimit");
    }
    return t(payday ? "payday.title" : "voice.answer.uncategorized");
}

interface Amount {
    amount: number;
    currency: string;
}

const moved = (was: Amount | null, now: Amount) =>
    was !== null && was.amount === now.amount && was.currency === now.currency ? [now] : [was, now];

/** One amount, or the one there was and the one it becomes. */
export function amountsOf(write: PlanWrite): Amount[] {
    let shown: (Amount | null)[];
    switch (write.do) {
        case "add": {
            shown = [write.draft];
            break;
        }
        case "delete": {
            shown = [write.item];
            break;
        }
        case "edit": {
            const { item, patch } = write;
            shown = moved(item, { amount: patch.amount ?? item.amount, currency: patch.currency ?? item.currency });
            break;
        }
        case "budget": {
            shown = moved(write.was, write);
            break;
        }
        case "removeBudget": {
            shown = [write.was];
            break;
        }
        case "editGoal": {
            const { goal, patch } = write;
            shown = moved(goal, { amount: patch.amount ?? goal.amount, currency: goal.currency });
            break;
        }
        case "removeGoal": {
            shown = [write.goal];
            break;
        }
        case "addAccount": {
            // What is owed reads as the row says it: owed.
            shown = [{ amount: Math.abs(write.balance), currency: write.currency }];
            break;
        }
        case "addCategory":
        case "archiveAccount":
        case "renameAccount":
        case "renameCategory":
        case "setting": {
            shown = [];
            break;
        }
        case "pay": {
            shown = [{ amount: write.amount, currency: write.owed.currency }];
            break;
        }
        default: {
            shown = [write];
        }
    }
    return shown.flatMap((amount) => (amount === null ? [] : [{ amount: amount.amount, currency: amount.currency }]));
}

function kindLabel(kind: { income: boolean } | null, t: TranslateFn): string {
    if (kind === null) {
        return t("transfers.title");
    }
    return t(kind.income ? "common.income" : "common.expense");
}

const accountNameIn = (db: Database, id: string | null) =>
    id === null ? null : (getAccountById(db, id)?.name ?? null);
const categoryNameIn = (db: Database, id: string | null) =>
    id === null ? null : (getCategoryById(db, id)?.name ?? null);

const change = (was: string | null, now: string | null) => [was, now].filter(Boolean).join(" → ");

function itemAccount(item: SavedOriItem, db: Database): string | null {
    return item.kind === "entry" ? accountNameIn(db, item.accountId) : null;
}

function entryDetail(write: EntryWrite, { db, dayOf, deletes, t }: PlanWording): (string | null)[] {
    if (write.do === "add") {
        const { draft } = write;
        return draft.kind === "transfer"
            ? [kindLabel(null, t), dayOf(draft.date), draft.details]
            : [
                  kindLabel(draft, t),
                  accountNameIn(db, draft.accountId),
                  draft.pendingCategory?.name ?? categoryNameIn(db, draft.categoryId),
                  dayOf(draft.date),
                  draft.recurrence === null ? null : scheduleLabel(t, draft.recurrence),
                  draft.details,
              ];
    }
    const { item } = write;
    if (write.do === "delete") {
        return [deletes ? null : t("common.delete"), dayOf(item.date), itemAccount(item, db)];
    }
    const { accountId, categoryId, date, details, merchant } = write.patch;
    const category = item.kind === "entry" ? categoryNameIn(db, item.categoryId) : null;
    return [
        date === undefined ? dayOf(item.date) : change(dayOf(item.date), dayOf(date)),
        merchant === undefined ? null : change(null, merchant),
        categoryId === undefined ? null : change(category, categoryNameIn(db, categoryId)),
        accountId === undefined ? null : change(itemAccount(item, db), accountNameIn(db, accountId)),
        details ?? null,
    ];
}

function debtLabel({ categoryId, verb }: Extract<MoneyWrite, { do: "debt" }>, t: TranslateFn): string {
    return t(categoryId !== null && (verb === "borrowed" || verb === "lent") ? CREDIT_KEY[verb] : VERB_KEY[verb]);
}

function moneyDetail(write: MoneyWrite, { db, dayOf, t }: PlanWording): (string | null)[] {
    const every = (type: number) => t("transaction.schedule.every", { interval: intervalPhrase(t, type, 1) });
    switch (write.do) {
        case "budget": {
            const { type, was } = write;
            const label = every(type);
            return [
                t("budgets.name.default"),
                was === null || was.type === type ? label : change(every(was.type), label),
            ];
        }
        case "removeBudget": {
            return [t("common.delete"), t("budgets.name.default"), every(write.was.type)];
        }
        case "goal": {
            return [t("goals.form.defaultName"), accountNameIn(db, write.accountId), dayOf(write.date)];
        }
        case "editGoal": {
            const { goal, patch } = write;
            return [
                t("goals.form.defaultName"),
                patch.date === undefined ? dayOf(goal.date) : change(dayOf(goal.date), dayOf(patch.date)),
                patch.name === undefined ? null : change(null, patch.name),
            ];
        }
        case "removeGoal": {
            return [t("common.delete"), t("goals.form.defaultName"), dayOf(write.goal.date)];
        }
        case "debt": {
            return [
                debtLabel(write, t),
                accountNameIn(db, write.accountId),
                categoryNameIn(db, write.categoryId),
                dayOf(write.date),
                write.details,
            ];
        }
        case "pay": {
            const { accountId, date, owed } = write;
            return [
                t("loans.installment.paymentOf", { n: owed.nth, total: owed.count }),
                accountNameIn(db, accountId),
                dayOf(date),
            ];
        }
        default: {
            const { accountId, next, pattern } = write;
            return [t(`payday.option.${pattern.kind}`), accountNameIn(db, accountId), dayOf(next)];
        }
    }
}

function settingLabel({ setting }: SettingWrite, value: string, t: TranslateFn): string {
    if (setting === "currency") {
        return value;
    }
    if (setting === "theme") {
        const option = THEME_OPTIONS.find(({ preference }) => preference === value);
        return option === undefined ? value : t(option.label);
    }
    return t(value === "on" ? "common.on" : "common.off");
}

export type NewAccount = Extract<SetupWrite, { do: "addAccount" }>;

/** `domain` only once its logo is here: until then nothing says the website is real. */
export const newAccountDetail = ({ kind }: NewAccount, domain: string | null, t: TranslateFn) =>
    [domain ?? t("accounts.nav.new"), kind === "liability" ? t("voice.account.liability") : null]
        .filter(Boolean)
        .join(" · ");

function setupDetail(write: SetupWrite, t: TranslateFn): (string | null)[] {
    switch (write.do) {
        case "addAccount": {
            return [newAccountDetail(write, null, t)];
        }
        case "archiveAccount": {
            return [t("accounts.archive")];
        }
        case "renameAccount": {
            return [t("transaction.field.account"), change(write.account.name, write.name)];
        }
        case "addCategory": {
            return [
                t(write.parent === null ? "nav.newCategory" : "nav.newSubcategory"),
                write.parent?.name ?? null,
                kindLabel(write, t),
            ];
        }
        case "renameCategory": {
            const { category, name } = write;
            return [t("transaction.field.category"), kindLabel(category, t), change(category.name, name)];
        }
        default: {
            const { value, was } = write;
            const label = settingLabel(write, value, t);
            return [value === was ? label : change(settingLabel(write, was, t), label)];
        }
    }
}

/** What the row does beyond its name and amount. */
export function detailOf(write: PlanWrite, wording: PlanWording): string {
    if (isSetupWrite(write)) {
        return setupDetail(write, wording.t).filter(Boolean).join(" · ");
    }
    const said = isEntryWrite(write) ? entryDetail(write, wording) : moneyDetail(write, wording);
    return said.filter(Boolean).join(" · ");
}
