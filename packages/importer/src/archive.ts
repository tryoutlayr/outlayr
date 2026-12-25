import { parseCsv } from "@outlayr/money/csv-read";
import { formatCsvRow } from "@outlayr/money/transaction-csv";

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
const ALL_ROWS_SUFFIX = "_all.csv";
const CSV_EXTENSION = /\.csv$/i;
const MAX_NESTED_ZIP_BYTES = 512 * 1024 * 1024;

export function isZip(bytes: Uint8Array): boolean {
    return ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

export interface Table {
    header: readonly string[];
    income: boolean;
    rows: readonly (readonly string[])[];
}

export const INCOME_TABLE = /\b(?:income|ingresos?|receitas?|entradas?|revenue|earnings)\b/i;
export const JOINED_HEADER = ["Date", "Amount", "Category", "Note", "Type", "Currency"];

function tableName(path: string): string {
    return (path.split("/").at(-1) ?? path).replace(CSV_EXTENSION, "");
}

// Each app supplies its installed fflate version so both keep their own decoder.
export function archiveTables(
    bytes: Uint8Array,
    csvLimit: number,
    { strFromU8, unzipSync }: Pick<typeof import("fflate"), "strFromU8" | "unzipSync">
): Table[] | null {
    /** Notion nests a zip per workspace page, so open one level of zips inside the export. */
    function csvEntries(
        input: Uint8Array,
        nested: boolean,
        budget: { csvBytes: number; nestedZipBytes: number }
    ): { name: string; text: string }[] {
        const entries = unzipSync(input, {
            filter: ({ name, originalSize }) => {
                if (name.startsWith("__MACOSX/")) {
                    return false;
                }
                if (CSV_EXTENSION.test(name)) {
                    budget.csvBytes -= originalSize;
                    if (budget.csvBytes < 0) {
                        throw new RangeError("The archive holds more CSV text than an import reads");
                    }
                    return true;
                }
                if (!nested && name.toLowerCase().endsWith(".zip")) {
                    budget.nestedZipBytes -= originalSize;
                    if (budget.nestedZipBytes < 0) {
                        throw new RangeError("The nested archives are too large to open");
                    }
                    return true;
                }
                return false;
            },
        });
        return Object.entries(entries).flatMap(([name, content]) =>
            CSV_EXTENSION.test(name) ? [{ name, text: strFromU8(content) }] : csvEntries(content, true, budget)
        );
    }

    let files: { name: string; text: string }[];
    try {
        files = csvEntries(bytes, false, { csvBytes: csvLimit, nestedZipBytes: MAX_NESTED_ZIP_BYTES });
    } catch (error) {
        if (error instanceof RangeError) {
            throw error;
        }
        return null;
    }

    const names = new Set(files.map(({ name }) => name.toLowerCase()));
    const groups = new Map<string, { header: string[]; income: boolean; rows: string[][] }>();
    for (const file of files) {
        const name = file.name.toLowerCase();
        // Notion writes both a filtered view and an unfiltered `_all` copy.
        if (!name.endsWith(ALL_ROWS_SUFFIX) && names.has(name.replace(CSV_EXTENSION, ALL_ROWS_SUFFIX))) {
            continue;
        }
        const [header, ...rows] = parseCsv(file.text);
        if (header == null) {
            continue;
        }
        const income = INCOME_TABLE.test(tableName(file.name));
        const key = `${income}:${formatCsvRow(header)}`;
        const group = groups.get(key) ?? { header, income, rows: [] };
        // Spreading a few hundred thousand rows into one call overflows the stack.
        for (const row of rows) {
            group.rows.push(row);
        }
        groups.set(key, group);
    }

    return [...groups.values()];
}
