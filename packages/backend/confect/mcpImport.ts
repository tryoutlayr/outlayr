import { decimalsFor } from "@outlayr/money/currency";
import { EntryKind } from "@outlayr/money/ledger-view";
import { DAY_MS, dayStart, isoDay, wallMidnight } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { roundMoney } from "@outlayr/money/round";
import * as Schema from "effect/Schema";

import { parseTimestamp } from "./lib/mcpTimestamp";
import { sameMerchant } from "./lib/sameMerchant";
import { fold } from "./mcpEntries";

// Convex stops a mutation after one second of code, and 200 inserts reach that on a busy server.
export const MAX_IMPORT_ROWS = 100;
export const MAX_IMPORT_ROW_ID = 200;
export const MAX_IMPORT_KEY = 200;
export const MAX_IMPORT_MATCHES = 5;
export const PROBLEM_ROWS_SHOWN = 10;
const DUPLICATE_DAY_SPAN = 3;

export const ImportRowFields = {
    accountId: Schema.NullOr(Schema.String),
    amount: Schema.Number,
    categoryId: Schema.NullOr(Schema.String),
    currency: Schema.String,
    date: Schema.String,
    kind: EntryKind,
    note: Schema.String,
    rowId: Schema.String,
    timestamp: Schema.optional(Schema.String),
};

export const ImportRowInput = Schema.Struct({
    account: Schema.optional(Schema.NullOr(Schema.String)),
    accountId: Schema.optional(Schema.NullOr(Schema.String)),
    amount: Schema.Number,
    category: Schema.optional(Schema.NullOr(Schema.String)),
    categoryId: Schema.optional(Schema.NullOr(Schema.String)),
    currency: Schema.optional(Schema.String),
    date: Schema.optional(Schema.String),
    kind: EntryKind,
    note: Schema.optional(Schema.String),
    rowId: Schema.String,
    timestamp: Schema.optional(Schema.String),
});
export type ImportRowInputValue = typeof ImportRowInput.Type;

export const PreviewImportInput = { rows: Schema.Array(ImportRowInput) };

export const ImportRow = Schema.Struct(ImportRowFields);
export type ImportRowValue = typeof ImportRow.Type;

export const ImportBatchRow = Schema.Struct({
    ...ImportRowFields,
    allowDuplicate: Schema.optional(Schema.Boolean),
});
export type ImportBatchRowValue = typeof ImportBatchRow.Type;

export const ImportTransactionsInput = {
    idempotencyKey: Schema.String,
    rows: Schema.Array(ImportBatchRow),
};

export const CategorySource = Schema.Literals(["given", "blank", "rule", "history"]);
export type CategorySourceValue = typeof CategorySource.Type;

export const ImportMatch = Schema.Struct({
    account: Schema.NullOr(Schema.String),
    amount: Schema.Number,
    currency: Schema.String,
    date: Schema.String,
    entryId: Schema.NullOr(Schema.String),
    note: Schema.String,
    rowId: Schema.NullOr(Schema.String),
    timestamp: Schema.optional(Schema.String),
});
export type ImportMatchValue = typeof ImportMatch.Type;

export const ReadyImportRow = Schema.Struct({
    account: Schema.NullOr(Schema.String),
    category: Schema.NullOr(Schema.String),
    categorySource: CategorySource,
    row: ImportRow,
});

export const DuplicateImportRow = Schema.Struct({
    account: Schema.NullOr(Schema.String),
    category: Schema.NullOr(Schema.String),
    categorySource: CategorySource,
    matches: Schema.mutable(Schema.Array(ImportMatch)),
    row: ImportRow,
});

export const UnresolvedImportRow = Schema.Struct({
    problems: Schema.mutable(Schema.Array(Schema.String)),
    rowId: Schema.String,
});

export const PreviewImportResult = Schema.Struct({
    duplicates: Schema.mutable(Schema.Array(DuplicateImportRow)),
    ready: Schema.mutable(Schema.Array(ReadyImportRow)),
    unresolved: Schema.mutable(Schema.Array(UnresolvedImportRow)),
});

export const ImportedRowStatus = Schema.Literals(["imported", "alreadyImported", "deletedSince"]);

export const ImportedRowResult = Schema.Struct({
    id: Schema.String,
    rowId: Schema.String,
    status: ImportedRowStatus,
    version: Schema.Number,
});
export type ImportedRowResultValue = typeof ImportedRowResult.Type;

export const ImportTransactionsResult = Schema.Struct({
    imported: Schema.Number,
    rows: Schema.mutable(Schema.Array(ImportedRowResult)),
});

export const batchRowsProblem = (rows: readonly { readonly rowId: string }[]): string | null => {
    if (rows.length === 0) {
        return "Pass at least one row to import.";
    }
    if (rows.length > MAX_IMPORT_ROWS) {
        return `Pass at most ${MAX_IMPORT_ROWS} rows at a time.`;
    }
    const seen = new Set<string>();
    for (const row of rows) {
        const rowId = row.rowId.trim();
        if (rowId.length === 0) {
            return "Every row needs a non-blank rowId.";
        }
        if (rowId.length > MAX_IMPORT_ROW_ID) {
            return `rowId must have at most ${MAX_IMPORT_ROW_ID} characters.`;
        }
        if (seen.has(rowId)) {
            return `rowId "${rowId}" appears more than once. Give every row a unique rowId.`;
        }
        seen.add(rowId);
    }
    return null;
};

const normalizedAmount = (raw: number, currency: string) =>
    Number.isFinite(raw) ? roundMoney(Math.abs(raw), decimalsFor(currency)) : null;

// Every field is part of the identity: a retry that changes one is checked as a new row, not reported as saved.
export const importRowContent = (key: string, row: ImportRowValue) => {
    const currency = row.currency.trim().toUpperCase();
    return JSON.stringify([
        "import",
        key,
        row.rowId.trim(),
        row.date.trim(),
        normalizedAmount(row.amount, currency),
        currency,
        row.kind,
        row.accountId,
        row.categoryId,
        row.note.trim(),
        // Date-only retries must still find rows imported before timestamps were supported.
        ...(row.timestamp === undefined ? [] : [parseTimestamp(row.timestamp)]),
    ]);
};

// roundMoney is exact but slow, and a wide batch keys every ledger row around it inside Convex's one second limit.
export const roundedAmount = (amount: number, currency: string) => {
    const decimals = decimalsFor(currency);
    return Number(amount.toFixed(decimals)) === amount ? amount : roundMoney(amount, decimals);
};

export const ledgerCurrency = (currency: string | null | undefined, mainCurrency: string) =>
    currency?.trim().toUpperCase() || mainCurrency;

const shiftDay = (day: string, delta: number) => isoDay(wallMidnight(day) + delta * DAY_MS, 0);

const daysApart = (left: string, right: string) =>
    Math.abs(Math.round((wallMidnight(left) - wallMidnight(right)) / DAY_MS));

export interface DuplicateMatch {
    readonly distance: number;
    readonly sameMerchant: boolean;
}

export const matchLedgerRow = (
    row: ImportRowValue,
    ledger: {
        readonly accountId?: string | null;
        readonly amount: number;
        readonly currency?: string | null;
        readonly date: number;
        readonly income: boolean;
        readonly note: string;
    },
    offsetAt: OffsetAt,
    mainCurrency: string
): DuplicateMatch | null => {
    const currency = ledgerCurrency(ledger.currency, mainCurrency);
    if (currency !== row.currency || ledger.income !== (row.kind === "income")) {
        return null;
    }
    const ledgerAccount = ledger.accountId ?? null;
    if (row.accountId !== null && ledgerAccount !== null && row.accountId !== ledgerAccount) {
        return null;
    }
    if (roundedAmount(row.amount, row.currency) !== roundedAmount(ledger.amount, currency)) {
        return null;
    }
    const ledgerDay = isoDay(ledger.date, offsetAt(ledger.date));
    const distance = daysApart(row.date, ledgerDay);
    if (distance === 0) {
        return { distance, sameMerchant: sameMerchant(row.note, ledger.note) };
    }
    if (distance <= DUPLICATE_DAY_SPAN && sameMerchant(row.note, ledger.note)) {
        return { distance, sameMerchant: true };
    }
    return null;
};

export const matchBatchRow = (row: ImportRowValue, earlier: ImportRowValue): DuplicateMatch | null => {
    if (
        row.date !== earlier.date ||
        row.currency !== earlier.currency ||
        row.kind !== earlier.kind ||
        (row.accountId !== null && earlier.accountId !== null && row.accountId !== earlier.accountId)
    ) {
        return null;
    }
    if (roundedAmount(row.amount, row.currency) !== roundedAmount(earlier.amount, earlier.currency)) {
        return null;
    }
    if (fold(row.note) !== fold(earlier.note)) {
        return null;
    }
    return { distance: 0, sameMerchant: sameMerchant(row.note, earlier.note) };
};

export const mergeLedgerWindows = (dates: readonly string[], offsetAt: OffsetAt) => {
    const ranges = [...new Set(dates)]
        .map((date) => ({
            from: dayStart(wallMidnight(shiftDay(date, -DUPLICATE_DAY_SPAN)), offsetAt),
            to: dayStart(wallMidnight(shiftDay(date, DUPLICATE_DAY_SPAN + 1)), offsetAt),
        }))
        .sort((a, b) => a.from - b.from);
    const merged: { from: number; to: number }[] = [];
    for (const range of ranges) {
        const last = merged.at(-1);
        if (last !== undefined && range.from <= last.to) {
            if (range.to > last.to) {
                last.to = range.to;
            }
        } else {
            merged.push({ ...range });
        }
    }
    return merged;
};

export const validationProblemMessage = (
    rows: readonly { readonly rowId: string; readonly problems: readonly string[] }[]
) => {
    const shown = rows.slice(0, PROBLEM_ROWS_SHOWN);
    const rest = rows.length - shown.length;
    const details = shown.map((row) => `${row.rowId}: ${row.problems.join(" ")}`).join(" ");
    const more = rest > 0 ? ` ${rest} more ${rest === 1 ? "row has" : "rows have"} problems not shown.` : "";
    return `No rows were imported. Fix these rows first: ${details}${more}`;
};

export const duplicateRefusalMessage = (rowIds: readonly string[]) =>
    `No rows were imported. These rows look like likely duplicates: ${rowIds.join(", ")}. Show them and their matches to the user; leave out the rows the user does not approve, or pass allowDuplicate: true for the ones the user approves.`;
