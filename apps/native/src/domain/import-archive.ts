import { archiveTables, INCOME_TABLE, JOINED_HEADER } from "@outlayr/importer/archive";
import type { Table } from "@outlayr/importer/archive";
import { formatCsvRow } from "@outlayr/money/transaction-csv";
import { strFromU8, unzipSync } from "fflate";

import { HARD_PARSE_REJECT_CHARS } from "./import-diagnosis";
import { guessMapping } from "./import-header";

export { isZip } from "@outlayr/importer/archive";

function cellAt(row: readonly string[], index: number | null): string {
    return index == null ? "" : (row[index] ?? "");
}

function joinLedgers(tables: readonly Table[]): string[][] {
    return tables.flatMap(({ header, income, rows }) => {
        const mapping = guessMapping(header);
        return rows.map((row) => [
            cellAt(row, mapping.date),
            cellAt(row, mapping.amount),
            cellAt(row, mapping.category ?? mapping.note),
            cellAt(row, mapping.note),
            mapping.type == null && income ? "Income" : cellAt(row, mapping.type),
            cellAt(row, mapping.currency),
        ]);
    });
}

export function csvFromArchive(bytes: Uint8Array): string | null {
    const tables = archiveTables(bytes, HARD_PARSE_REJECT_CHARS, { strFromU8, unzipSync });
    return tables === null ? null : csvFromTables(tables);
}

export function csvFromNotionTables(
    tables: readonly { header: readonly string[]; rows: readonly (readonly string[])[]; title: string }[]
): string | null {
    return csvFromTables(tables.map(({ header, rows, title }) => ({ header, income: INCOME_TABLE.test(title), rows })));
}

function csvFromTables(tables: readonly Table[]): string | null {
    const ledgers = tables.filter(({ header }) => {
        const mapping = guessMapping(header);
        return mapping.date != null && mapping.amount != null;
    });
    if (ledgers.length > 1) {
        return [JOINED_HEADER, ...joinLedgers(ledgers)].map(formatCsvRow).join("\n");
    }

    let best: Table | null = null;
    for (const table of ledgers.length === 1 ? ledgers : tables) {
        if (best == null || table.rows.length > best.rows.length) {
            best = table;
        }
    }
    return best == null ? null : [best.header, ...best.rows].map(formatCsvRow).join("\n");
}
