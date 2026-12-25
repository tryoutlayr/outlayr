import { decimalsFor } from "@outlayr/money/currency";
import { isoDay } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";

import type { Ledger } from "../../../lib/dashboard-series-ledger";
import { wallInstant, wallText } from "../../../lib/entry-writes";
import type { CommitRow } from "../../../lib/ledger-committer";
import { createdTransfer } from "../../../lib/transfer-create";
import { targetInstant } from "../goals/model";
import type { Move, MovedRows } from "./dialog-support";
import type { NewDebtProblem, NewVerb, PlanChoice } from "./flow-context";
import type { DebtRow } from "./model";
import { plansOf } from "./model";
import { createdPerson, debtTransferInput, movementProblem, onCreditRows, outsideMove, payoffPlanRows } from "./writes";

export const isOnCredit = (verb: NewVerb) => verb === "bought" || verb === "sold";

export const signedByVerb = (verb: NewVerb, amount: number) =>
    verb === "borrowed" || verb === "bought" ? -amount : amount;

const amountText = (amount: number, currency: string) => {
    const decimals = decimalsFor(currency);
    return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: decimals,
        minimumFractionDigits: decimals,
    }).format(amount);
};

const instantOf = (ledger: Pick<Ledger, "offsetAt" | "today">, day: string, at: number) =>
    day === ledger.today ? at : wallInstant(`${day}${wallText(at, ledger).slice(10)}`, ledger);

export function plansFor(ledger: Ledger, person: DebtRow | null) {
    if (person === null) {
        return { all: [], live: null };
    }
    return {
        all: plansOf(ledger, person.account.id),
        live: person.line?.endedOn === null ? person.line.goal : null,
    };
}

export interface NewDebtEntry {
    amount: number;
    categoryId: string | null;
    currency: string;
    move: Move;
    name: string;
    note: string;
    person: DebtRow | null;
    planCapFull: boolean;
    planChoice: PlanChoice | null;
    planDay: string | null;
    usd: number | null;
    verb: NewVerb;
}

export const balanceAfter = (entry: Pick<NewDebtEntry, "amount" | "currency" | "person" | "verb">) =>
    roundMoney(
        (entry.person?.account.balance ?? 0) + signedByVerb(entry.verb, entry.amount),
        decimalsFor(entry.currency)
    );

/** The live plan's target day, or null when no plan is running. */
export function livePlanDay(ledger: Ledger, person: DebtRow | null): string | null {
    const { live } = plansFor(ledger, person);
    if (!live || live.targetDate === null) {
        return null;
    }
    return isoDay(live.targetDate, ledger.offsetAt(live.targetDate));
}

// An entry that carries the balance across zero ends the running plan, so the new side starts its own.
const crossesZero = (person: DebtRow | null, after: number) => (person?.account.balance ?? 0) * after < 0;

/** A running plan whose target day the pay-by choice would change. */
export function planMove(ledger: Ledger, person: DebtRow | null, planDay: string | null, after: number) {
    const oldDay = crossesZero(person, after) ? null : livePlanDay(ledger, person);
    if (oldDay === null || planDay === null || oldDay === planDay) {
        return null;
    }
    return { newDay: planDay, oldDay };
}

export function movedRows(
    ledger: Ledger,
    {
        amount,
        at,
        move,
        note,
        person,
        verb,
    }: {
        amount: number;
        at: number;
        move: Move;
        note: string;
        person: { currency: string; id: string };
        verb: "borrowed" | "gotPaidBack" | "lent" | "paidBack";
    }
): MovedRows {
    const date = instantOf(ledger, move.state.day, at);
    const { account } = move;
    if (account === null) {
        const row = outsideMove(
            ledger.books,
            { amount, date, note, person, usd: move.usd, verb },
            crypto.randomUUID(),
            at
        );
        const priced = row.table === "outsideMoves" && row.fields.amountUsd !== null;
        return priced ? { rows: [row] } : { problem: "rateMissing" };
    }
    const input = debtTransferInput({
        account: { accountId: account.id, amount: move.cross, currency: account.currency },
        byHand: move.crossByHand,
        date,
        note,
        person: { accountId: person.id, amount, currency: person.currency },
        verb,
    });
    const problem = movementProblem(ledger, input);
    return problem === null
        ? { rows: createdTransfer(ledger, crypto.randomUUID(), input, at) }
        : { problem: "rateMissing" };
}

function movementRows(ledger: Ledger, entry: NewDebtEntry, id: string, at: number): MovedRows {
    const { amount, currency, move, person, usd, verb } = entry;
    const opened = person
        ? []
        : [
              createdPerson(
                  ledger.books,
                  {
                      currency,
                      name: entry.name,
                      opening: 0,
                      openingUsd: null,
                      openedAt: instantOf(ledger, move.state.day, at),
                  },
                  id,
                  at
              ),
          ];
    if (isOnCredit(verb)) {
        const made = onCreditRows(
            ledger,
            {
                amountText: amountText(amount, currency),
                categoryId: entry.categoryId,
                currency,
                dateText: wallText(instantOf(ledger, move.state.day, at), ledger),
                income: verb === "sold",
                note: entry.note,
                personId: id,
                usd,
            },
            amount,
            crypto.randomUUID(),
            at
        );
        if ("problem" in made) {
            return { problem: made.problem === "rateMissing" ? "rateMissing" : "saveFailed" };
        }
        return { rows: [...opened, ...made.rows] };
    }
    const moved = movedRows(ledger, {
        amount,
        at,
        move,
        note: entry.note,
        person: { currency, id },
        verb: verb === "borrowed" ? "borrowed" : "lent",
    });
    return "problem" in moved ? moved : { rows: [...opened, ...moved.rows] };
}

export type NewDebtWriteProblem = "choiceRequired" | "planCap" | NewDebtProblem;

/** The person, the movement, and the payoff plan the entry asks for, or why it cannot be written. */
export function newDebtWriteRows(
    ledger: Ledger,
    entry: NewDebtEntry,
    id: string,
    goalId: string,
    at: number
): { problem: NewDebtWriteProblem } | { rows: CommitRow[] } {
    const after = balanceAfter(entry);
    const made = movementRows(ledger, entry, id, at);
    if ("problem" in made) {
        return made;
    }
    if (entry.planDay === null || after === 0) {
        return { rows: made.rows };
    }
    const found = plansFor(ledger, entry.person);
    const plans = crossesZero(entry.person, after) ? { ...found, live: null } : found;
    const move = planMove(ledger, entry.person, entry.planDay, after);
    if (move !== null) {
        if (entry.planChoice === null) {
            return { problem: "choiceRequired" };
        }
        if (entry.planChoice === "keep") {
            return { rows: made.rows };
        }
    } else if (plans.live !== null) {
        // The running plan already ends on that day, so the entries alone are enough.
        return { rows: made.rows };
    }
    if (plans.live === null && entry.planCapFull) {
        return { problem: "planCap" };
    }
    const planned = payoffPlanRows(
        ledger.books,
        { accountId: id, balance: after, currency: entry.currency, name: entry.name },
        plans,
        targetInstant(ledger, entry.planDay),
        goalId,
        at
    );
    return planned === null ? { problem: "rateMissing" } : { rows: [...made.rows, ...planned] };
}
