import { archiveTables, INCOME_TABLE, JOINED_HEADER } from "@outlayr/importer/archive";
import type { Table } from "@outlayr/importer/archive";
import { parseCsvAmount } from "@outlayr/money/csv-read";
import { formatCsvRow } from "@outlayr/money/transaction-csv";
import { strFromU8, unzipSync } from "fflate";

import { guessTargets } from "./import-file";
import type { Target } from "./import-file";

export { isZip } from "@outlayr/importer/archive";

const MAX_CSV_CHARS = 20_000_000;

function columnsOf(header: readonly string[], rows: readonly (readonly string[])[]) {
    const targets = guessTargets({ header, rows: rows.slice(0, 50), width: header.length });
    const at = (...wanted: Target[]) => {
        const index = targets.findIndex((target) => wanted.includes(target));
        return index === -1 ? null : index;
    };
    return {
        amount: at("amount", "amountOut"),
        category: at("category"),
        currency: at("currency"),
        date: at("date"),
        note: at("merchant"),
        type: at("type"),
    };
}

const cell = (row: readonly string[], index: number | null) => (index === null ? "" : (row[index] ?? ""));

/**
 * Notion tables keep amounts positive and say the direction by which table they sit in, so a table with no type
 * column and no negative amount is spending unless its name says income.
 */
function impliedType(table: Table, columns: ReturnType<typeof columnsOf>): string | null {
    if (columns.type !== null) {
        return null;
    }
    if (table.income) {
        return "Income";
    }
    const signed = table.rows.some((row) => (parseCsvAmount(cell(row, columns.amount)) ?? 0) < 0);
    return signed ? null : "Expense";
}

function csvFromTables(tables: readonly Table[]): string | null {
    const read = tables.map((table) => ({ ...table, columns: columnsOf(table.header, table.rows) }));
    const ledgers = read.filter(({ columns }) => columns.date !== null && columns.amount !== null);
    if (ledgers.length > 1) {
        const rows = ledgers.flatMap((table) => {
            const { columns } = table;
            const implied = impliedType(table, columns);
            return table.rows.map((row) => [
                cell(row, columns.date),
                cell(row, columns.amount),
                cell(row, columns.category ?? columns.note),
                cell(row, columns.note),
                implied ?? cell(row, columns.type),
                cell(row, columns.currency),
            ]);
        });
        return [JOINED_HEADER, ...rows].map(formatCsvRow).join("\n");
    }
    const [ledger] = ledgers;
    if (ledger) {
        const implied = impliedType(ledger, ledger.columns);
        const lines =
            implied === null
                ? [ledger.header, ...ledger.rows]
                : [[...ledger.header, "Type"], ...ledger.rows.map((row) => [...row, implied])];
        return lines.map(formatCsvRow).join("\n");
    }
    const best = read.reduce<Table | null>(
        (top, table) => (top && top.rows.length >= table.rows.length ? top : table),
        null
    );
    return best === null ? null : [best.header, ...best.rows].map(formatCsvRow).join("\n");
}

/** A Notion export's ledger as one CSV, or null when the zip holds no CSV. Throws RangeError past the size budget. */
export function csvFromArchive(bytes: Uint8Array): string | null {
    const tables = archiveTables(bytes, MAX_CSV_CHARS, { strFromU8, unzipSync });
    return tables === null ? null : csvFromTables(tables);
}

export function csvFromNotionTables(
    tables: readonly { header: readonly string[]; rows: readonly (readonly string[])[]; title: string }[]
): string | null {
    return csvFromTables(tables.map(({ header, rows, title }) => ({ header, income: INCOME_TABLE.test(title), rows })));
}
