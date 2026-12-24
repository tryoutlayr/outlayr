import { isPerson } from "@outlayr/money/account-kind";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { settledBalanceAt } from "@/data/accounts";
import { accountsRepo, getAccountById } from "@/data/accounts-core";
import { budgetsRepo } from "@/data/budgets-core";
import { getCategoryById } from "@/data/categories-core";
import { createPerson, recordBoughtOnCredit } from "@/data/debts-core";
import { installmentsRepo } from "@/data/installments-core";
import { recordLoanPaymentInTransaction } from "@/data/loans-core";
import { savingsGoalsRepo } from "@/data/savings-goals-core";
import { loadValuationIn } from "@/data/valuation-source";
import type { Database } from "@/db/client";
import { paymentSource } from "@/domain/installment-payment";
import { named } from "@/domain/ori-answer";
import type { MoneyWrite } from "@/domain/ori-money";
import { translateNow } from "@/i18n/runtime";
import { posthog } from "@/lib/posthog";
import { trackUsage } from "@/lib/usage-events";

import { savePayday } from "./payday-commands";
import { writeDebt } from "./planning-commands";
import { rearmInstallmentReminders } from "./surfaces-commands";

/** What an account holds has no exact value today, and a goal is measured from it for good. */
export class OriGoalUnvalued extends Schema.TaggedError<OriGoalUnvalued>()("OriGoalUnvalued", {
    account: Schema.String,
}) {}

class OriAccountMissing extends Schema.TaggedError<OriAccountMissing>()("OriAccountMissing", {}) {}

const nothing = Effect.void;

const created = (kind: "category" | "goal" | "overall") =>
    Effect.sync(() => posthog?.capture("budget_created", { kind }));

const accountIn = Effect.fn("OriMoney.accountIn")(function* accountIn(db: Database, id: string) {
    const account = yield* Effect.sync(() => getAccountById(db, id));
    return account ?? (yield* new OriAccountMissing());
});

const setBudget = Effect.fn("OriMoney.setBudget")(function* setBudget(
    db: Database,
    { amount, categoryId, type, was }: Extract<MoneyWrite, { do: "budget" }>
) {
    if (categoryId === null) {
        if (was === null) {
            yield* budgetsRepo.createMainBudget(db, { amount, type });
            return created("overall");
        }
        yield* budgetsRepo.patchMainBudget(db, was.id, { amount, type });
        return nothing;
    }
    if (was === null) {
        yield* budgetsRepo.createBudget(db, { amount, categoryId, type });
        return created("category");
    }
    yield* budgetsRepo.patchBudget(db, was.id, { amount, type });
    return nothing;
});

const addGoal = Effect.fn("OriMoney.addGoal")(function* addGoal(
    db: Database,
    { accountId, amount, currency, date, name }: Extract<MoneyWrite, { do: "goal" }>
) {
    const account = yield* accountIn(db, accountId);
    const valuation = yield* loadValuationIn(db, currency);
    const balance = yield* settledBalanceAt(db, account, valuation, yield* DateTime.nowAsDate);
    if (!balance.exact) {
        return yield* new OriGoalUnvalued({ account: account.name });
    }
    yield* savingsGoalsRepo
        .create(db, { accountId, currency, name, startAmount: balance.value, targetAmount: amount, targetDate: date })
        .pipe(Effect.catchTags({ GoalValuationError: () => new OriGoalUnvalued({ account: account.name }) }));
    return created("goal");
});

/** An earlier change in the same plan may have just added them. */
const personIn = Effect.fn("OriMoney.personIn")(function* personIn(
    db: Database,
    { currency, personId, personName: name }: Extract<MoneyWrite, { do: "debt" }>
) {
    if (personId !== null) {
        return yield* accountIn(db, personId);
    }
    const open = yield* accountsRepo.listActive(db);
    const [added] = named(
        name,
        open.filter((row) => isPerson(row))
    );
    return added ?? (yield* accountIn(db, yield* createPerson(db, { currency, name })));
});

const recordDebt = Effect.fn("OriMoney.recordDebt")(function* recordDebt(
    db: Database,
    write: Extract<MoneyWrite, { do: "debt" }>
) {
    const { accountId, amount, categoryId, currency, date, details, personName, verb } = write;
    // Added before the debt, not with it: what they open with would keep neither its day nor its note.
    const person = yield* personIn(db, write);
    if (categoryId !== null && verb === "borrowed") {
        yield* recordBoughtOnCredit(db, {
            amount,
            categoryId,
            date,
            note: details ?? undefined,
            person,
        });
        return;
    }
    yield* writeDebt(db, {
        account: accountId === null ? null : yield* accountIn(db, accountId),
        amount,
        category: categoryId === null ? null : getCategoryById(db, categoryId),
        date,
        newName: personName,
        note: details ?? "",
        person,
        personCurrency: currency,
        rate: null,
        theirAmount: amount,
        verb,
    });
});

const pay = Effect.fn("OriMoney.pay")(function* pay(
    db: Database,
    { accountId, amount, date, owed }: Extract<MoneyWrite, { do: "pay" }>
) {
    if (owed.kind === "loan") {
        yield* recordLoanPaymentInTransaction(db, { amount, date, fromAccountId: accountId, loanId: owed.id });
        return;
    }
    const { currency } = owed;
    const source = paymentSource(amount, { currency, id: accountId }, currency, null);
    yield* installmentsRepo.recordPayment(db, { amount, date, planId: owed.id, source });
});

/** Writes one change and returns what to do about it once every other one is in too. */
export const carryOutMoney = Effect.fn("OriMoney.carryOut")(function* carryOutMoney(db: Database, write: MoneyWrite) {
    switch (write.do) {
        case "budget": {
            return yield* setBudget(db, write);
        }
        case "removeBudget": {
            yield* write.was.categoryId === null
                ? budgetsRepo.deleteMainBudget(db, write.was.id)
                : budgetsRepo.deleteBudget(db, write.was.id);
            return nothing;
        }
        case "goal": {
            return yield* addGoal(db, write);
        }
        case "editGoal": {
            const { amount, date, name } = write.patch;
            yield* savingsGoalsRepo.update(db, write.goal.id, {
                ...(amount !== undefined && { targetAmount: amount }),
                ...(date !== undefined && { targetDate: date }),
                ...(name !== undefined && { name }),
            });
            return nothing;
        }
        case "removeGoal": {
            yield* savingsGoalsRepo.remove(db, write.goal.id, yield* DateTime.nowAsDate);
            return Effect.sync(() => trackUsage("item_deleted", { kind: "goal" }));
        }
        case "debt": {
            yield* recordDebt(db, write);
            return nothing;
        }
        case "pay": {
            yield* pay(db, write);
            return Effect.sync(() => rearmInstallmentReminders(db));
        }
        default: {
            const { accountId, amount, currency, name, next, pattern } = write;
            yield* savePayday({
                accountId,
                amount,
                currency,
                db,
                name: name ?? translateNow("payday.title"),
                next,
                pattern,
            });
            return nothing;
        }
    }
});
