import { decimalsFor } from "./currency";
import { toCells } from "./currency-totals";
import type { CurrencyCell, CurrencyEntry } from "./currency-totals";
import { DAY_MS } from "./ledger-zone";

export const LEDGER_CELLS_VERSION = 1;

export function ledgerCutoff(asOf: number, months: number) {
    const now = new Date(asOf);
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1);
}

export const accountCutoff = (asOf: number) => ledgerCutoff(asOf, 12);

export type LedgerCellLeg = "flow" | "inbound" | "outbound" | "outsideMove" | "outsidePayment";

export interface LedgerCell extends CurrencyCell {
    leg: LedgerCellLeg;
    ref: string;
}

interface Sequenced {
    date: number;
    seq: number;
}

export interface LedgerCellRows {
    outsideMoves: readonly (Sequenced & { accountId: string; amount: number; amountUsd: number | null })[];
    outsidePayments: readonly (Sequenced & { amount: number; amountUsd: number | null; planId: string })[];
    transactions: readonly (Sequenced &
        Omit<CurrencyEntry, "date"> & {
            accountId?: string | null;
        })[];
    transfers: readonly (Sequenced & {
        fromAccountId: string;
        fromAmount: number;
        fromAmountUsd: number | null;
        fromCurrency: string;
        toAccountId: string;
        toAmount: number;
        toAmountUsd: number | null;
        toCurrency: string;
    })[];
}

type Placed = CurrencyEntry & { leg: LedgerCellLeg; ref: string; seq: number };

const bySeq = (a: { seq: number }, b: { seq: number }) => a.seq - b.seq;

export const compareLedgerCells = (a: LedgerCell, b: LedgerCell) =>
    a.ref.localeCompare(b.ref) ||
    a.leg.localeCompare(b.leg) ||
    a.dateKey.localeCompare(b.dateKey) ||
    (a.currencyCode ?? "").localeCompare(b.currencyCode ?? "") ||
    Number(a.income) - Number(b.income);

function placedRows(rows: LedgerCellRows): Placed[] {
    const placed: Placed[] = [];
    for (const { accountId, date, ...row } of rows.transactions) {
        if (accountId != null) {
            placed.push({ ...row, date: new Date(date), leg: "flow", ref: accountId });
        }
    }
    for (const row of rows.transfers) {
        const date = new Date(row.date);
        placed.push(
            {
                amount: row.fromAmount,
                amountUsd: row.fromAmountUsd,
                currency: row.fromCurrency,
                date,
                income: false,
                leg: "outbound",
                ref: row.fromAccountId,
                seq: row.seq,
            },
            {
                amount: row.toAmount,
                amountUsd: row.toAmountUsd,
                currency: row.toCurrency,
                date,
                income: true,
                leg: "inbound",
                ref: row.toAccountId,
                seq: row.seq,
            }
        );
    }
    for (const row of rows.outsidePayments) {
        placed.push({
            amount: row.amount,
            amountUsd: row.amountUsd,
            date: new Date(row.date),
            income: true,
            leg: "outsidePayment",
            ref: row.planId,
            seq: row.seq,
        });
    }
    for (const row of rows.outsideMoves) {
        placed.push({
            amount: row.amount,
            amountUsd: row.amountUsd,
            date: new Date(row.date),
            income: true,
            leg: "outsideMove",
            ref: row.accountId,
            seq: row.seq,
        });
    }
    return placed;
}

// Summed in `seq` order: upkeep and a rebuild must write the same floats. See docs/internals/ledger-cells.md.
export function ledgerCellsOf(rows: LedgerCellRows): LedgerCell[] {
    const groups = new Map<string, Pick<Placed, "leg" | "ref"> & { rows: Placed[] }>();
    for (const row of placedRows(rows)) {
        const key = `${row.leg}|${row.ref}`;
        const group = groups.get(key);
        if (group) {
            group.rows.push(row);
        } else {
            groups.set(key, { leg: row.leg, ref: row.ref, rows: [row] });
        }
    }
    return [...groups.values()]
        .flatMap(({ leg, ref, rows: group }) => toCells(group.sort(bySeq)).map((cell) => ({ ...cell, leg, ref })))
        .sort(compareLedgerCells);
}

export type OpeningCell = CurrencyCell & { accountId: string };

const OUTSIDE_LEGS: ReadonlySet<LedgerCellLeg> = new Set(["outsideMove", "outsidePayment"]);

export function openingCells(
    cells: readonly LedgerCell[],
    accounts: readonly { currency: string; deletedAt: number | null; localId: string }[],
    plans: readonly { accountId: string; deletedAt: number | null; localId: string }[]
): OpeningCell[] {
    const currencyOf = new Map(
        accounts.filter((row) => row.deletedAt === null).map((row) => [row.localId, row.currency])
    );
    const planAccount = new Map(
        plans.filter((row) => row.deletedAt === null).map((row) => [row.localId, row.accountId])
    );
    const folded = new Map<string, OpeningCell>();
    for (const { leg, ref, ...cell } of cells) {
        const accountId = leg === "outsidePayment" ? planAccount.get(ref) : ref;
        const currency = accountId === undefined ? undefined : currencyOf.get(accountId);
        if (accountId === undefined || currency === undefined) {
            continue;
        }
        const currencyCode = OUTSIDE_LEGS.has(leg) ? currency : cell.currencyCode;
        const dateKey = currencyCode === currency || currency === "USD" ? "" : cell.dateKey;
        const key = `${accountId}|${dateKey === "" ? "" : leg}|${currencyCode}|${dateKey}|${cell.income}`;
        const sum = folded.get(key);
        if (sum) {
            sum.amount += cell.amount;
            sum.amountUsd += cell.amountUsd;
            sum.count += cell.count;
            sum.unconvertedAmount += cell.unconvertedAmount;
            sum.unconvertedCount += cell.unconvertedCount;
        } else {
            folded.set(key, {
                accountId,
                amount: cell.amount,
                amountUsd: cell.amountUsd,
                count: cell.count,
                currencyCode,
                dateKey,
                income: cell.income,
                unconvertedAmount: cell.unconvertedAmount,
                unconvertedCount: cell.unconvertedCount,
            });
        }
    }
    return [...folded.values()];
}

export interface HomeFlow {
    accountId: string | null;
    first: number;
    last: number;
    income: number;
    spent: number;
}

export interface HomeHistory {
    currency: string;
    flows: readonly HomeFlow[];
    since: number;
    until: number;
}

interface HomeEntry {
    accountId: string | null;
    amount: number;
    currency: string | null;
    date: number;
    income: boolean;
}

// Keep the boundary days separate. The reader checks both ends of every group against the ledger's local calendar.
export function homeHistoryOf(entries: readonly HomeEntry[], since: number, until: number): HomeHistory | null {
    const currency = entries[0]?.currency;
    if (!currency) {
        return null;
    }
    const scale = 10 ** decimalsFor(currency);
    const flows = new Map<string, HomeFlow>();
    let magnitude = 0;
    for (const row of entries) {
        const units = Math.round(row.amount * scale);
        magnitude += Math.abs(units);
        if (row.currency !== currency || units / scale !== row.amount || magnitude > 1e10) {
            return null;
        }
        const day = new Date(row.date);
        const month = day.getUTCMonth();
        const edge = day.getUTCDate() === 1 || new Date(row.date + DAY_MS).getUTCMonth() !== month;
        const key = JSON.stringify([row.accountId, day.getUTCFullYear(), month, edge ? day.getUTCDate() : 0]);
        const flow = flows.get(key) ?? {
            accountId: row.accountId,
            first: row.date,
            last: row.date,
            income: 0,
            spent: 0,
        };
        flow.first = Math.min(flow.first, row.date);
        flow.last = Math.max(flow.last, row.date);
        flow[row.income ? "income" : "spent"] += units;
        flows.set(key, flow);
    }
    if (flows.size > 160 || flows.size * 3 >= entries.length) {
        return null;
    }
    return {
        currency,
        since,
        until,
        flows: [...flows.values()].map((flow) => ({ ...flow, income: flow.income / scale, spent: flow.spent / scale })),
    };
}

export function homeBalances(history: HomeHistory, through: number) {
    const amounts = new Map<string, number>();
    for (const { accountId, income, last, spent } of history.flows) {
        if (accountId && last <= through) {
            amounts.set(accountId, (amounts.get(accountId) ?? 0) + income - spent);
        }
    }
    return amounts;
}
