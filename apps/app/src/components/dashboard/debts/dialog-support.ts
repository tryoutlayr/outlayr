import { decimalsFor, isUsdValued } from "@outlayr/money/currency";
import { FREE_PAYOFF_PLANS, freeLimitUsage, fullAccountCaps } from "@outlayr/money/free-limits";
import { roundMoney } from "@outlayr/money/round";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { useProLocked } from "@/lib/account-state";
import { frozenUsd } from "@/lib/account-writes";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { wallInstant } from "@/lib/entry-writes";
import type { CommitRow } from "@/lib/ledger-committer";
import { marketRate } from "@/lib/transfer-create";

import type { MoveValues } from "./flow-context";
import { liveLine, peopleOf, useDebts } from "./parts";

export const DEFAULT_PLAN_MONTHS = 2;

export type Problem = "rateMissing" | "saveFailed" | null;

export { addMonthsClamped as addMonths } from "@/lib/typed-day";

export function useWrite() {
    const committer = useLedgerCommitter();
    const { form } = useIntlayer("dashboard-debts");
    return (rows: readonly CommitRow[], text: string, undoable = false): Promise<boolean> => {
        if (!undoable) {
            return committer.commit(rows, { failed: form.saveFailed.value, saved: text });
        }
        const { settled } = committer.commitWithUndo(rows, { failed: form.saveFailed.value, text });
        // An undone commit was never sent, so only a failure is worth reopening the form for.
        return settled.then((outcome) => outcome.status !== "failed");
    };
}

/** Accounts the free cap counts: archived ones still hold a slot, deleted ones do not. */
export function useAccountCaps() {
    const { ledger } = useDashboard();
    const locked = useProLocked();
    const live = ledger.books.accounts
        .filter((row) => row.deletedAt === null)
        .map((row) => ({ kind: row.kind ?? "asset", name: row.name }));
    return { ...fullAccountCaps(live, locked), used: freeLimitUsage(live) };
}

/** Plans on the account being edited never count, so changing one is never capped. */
export function usePayoffPlanGate() {
    const { model } = useDebts();
    const locked = useProLocked();
    const used = (accountId: string | null) =>
        [...peopleOf(model), ...model.cards].filter((row) => row.account.id !== accountId && liveLine(row) !== null)
            .length;
    return {
        full: (accountId: string | null) => locked && used(accountId) >= FREE_PAYOFF_PLANS,
        used,
    };
}

/** Bank accounts and cards: what money can move in or out of. */
export function useMoneyAccounts() {
    const { rows } = useDebts();
    return rows.filter((row) => row.kind !== "person");
}

export const defaultAccount = (rows: readonly AccountRow[], currency: string) =>
    (rows.find((row) => row.kind === "asset" && row.currency === currency) ?? rows.find((row) => row.kind === "asset"))
        ?.id ?? null;

export interface MoveState {
    /** Undefined while the pick follows the default account. */
    accountId: string | null | undefined;
    /** Undefined while the other leg follows the day's rate. */
    cross: number | null | undefined;
    dateInvalid: boolean;
    day: string;
    usd: number | null;
}

export function useMoveState(initial?: MoveValues) {
    const { ledger } = useDashboard();
    const dateInvalid = useRef(false);
    const [state, setState] = useState<MoveState>({
        accountId: initial?.accountId,
        cross: initial?.cross,
        dateInvalid: false,
        day: initial?.day ?? ledger.today,
        usd: initial?.usd ?? null,
    });
    const set = (patch: Partial<MoveState>) => setState((last) => ({ ...last, ...patch }));
    const setDateInvalid = (invalid: boolean) => {
        dateInvalid.current = invalid;
        setState((last) => (last.dateInvalid === invalid ? last : { ...last, dateInvalid: invalid }));
    };
    return [state, set, setDateInvalid, dateInvalid] as const;
}

export const pickedId = (state: MoveState, fallback: string | null) =>
    state.accountId === undefined ? fallback : state.accountId;

const usdMissing = (ledger: Ledger, currency: string, day: string) =>
    !isUsdValued(currency) && frozenUsd(ledger.books, 1, currency, wallInstant(`${day}T12:00`, ledger)) === null;

export interface MoveInput {
    amount: number;
    fallback: string | null;
    personCurrency: string;
    rows: readonly AccountRow[];
    state: MoveState;
}

/** Where the money went and when, with the second leg asked for only when the currencies cross. */
export function moveOf(ledger: Ledger, { amount, fallback, personCurrency, rows, state }: MoveInput) {
    const account = rows.find((row) => row.id === pickedId(state, fallback)) ?? null;
    const crossed = account !== null && account.currency !== personCurrency;
    const accountCurrency = account?.currency ?? personCurrency;
    const rate = crossed ? marketRate(ledger, personCurrency, accountCurrency, `${state.day}T12:00`) : null;
    const market = rate !== null && amount > 0 ? roundMoney(amount * rate, decimalsFor(accountCurrency)) : null;
    const crossAmount = state.cross === undefined ? market : state.cross;
    const needsUsd = account === null && usdMissing(ledger, personCurrency, state.day);
    return {
        account,
        cross: crossed ? (crossAmount ?? 0) : amount,
        crossAmount,
        crossByHand: state.cross !== undefined,
        crossed,
        needsUsd,
        state,
        usd: needsUsd ? (state.usd ?? 0) : null,
    };
}

export type Move = ReturnType<typeof moveOf> & {
    dateInvalid: RefObject<boolean>;
    set: (patch: Partial<MoveState>) => void;
    setDateInvalid: (invalid: boolean) => void;
};

export function useMove(rows: readonly AccountRow[], personCurrency: string, amount: number) {
    const { ledger } = useDashboard();
    const [state, set, setDateInvalid, dateInvalid] = useMoveState();
    const fallback = defaultAccount(rows, personCurrency);
    return { ...moveOf(ledger, { amount, fallback, personCurrency, rows, state }), dateInvalid, set, setDateInvalid };
}

export const moveProblems = (move: Move, withDate = true) => ({
    cross: move.crossed && !(move.cross > 0),
    date: withDate && move.dateInvalid.current,
    usd: move.needsUsd && !((move.usd ?? 0) > 0),
});

/** A transfer when an account took part, else a move that only shifts the balance. */
export type MovedRows = { problem: "rateMissing" | "saveFailed" } | { rows: CommitRow[] };

export function useSettledToast() {
    const { settle } = useIntlayer("dashboard-debts");
    return (name: string) => settle.toast({ name }).value;
}
