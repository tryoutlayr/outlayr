import { randomInt } from "node:crypto";

import { detectDecimalSeparator, parseCsvAmount } from "@outlayr/money/csv-read";
import type { DecimalSeparator } from "@outlayr/money/csv-read";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

import { normalizeLabel } from "../src/matching";
import { guessTuCajaCurrency } from "../src/sources/tu-caja";

export interface Anonymized {
    bytes: Uint8Array;
    /** Original words that were replaced; none may survive into the fixture. */
    replaced: ReadonlySet<string>;
    /** Parts copied as they were, for a person to read before committing. */
    review: readonly string[];
}

type Role = "keep" | "amount" | "account" | "text";

// Parsers key on these columns (types, categories, days, currencies), so they stay as written.
const KEPT_COLUMN = /^(?:fecha|hora|tipo|categoria|subcategoria|moneda|tasa|compartido|estado)$/u;

const roleOf = (header: string): Role => {
    const key = normalizeLabel(header);
    if (key.startsWith("cuenta")) {
        return "account";
    }
    if (/^(?:monto|tu parte|importe)/u.test(key)) {
        return "amount";
    }
    return KEPT_COLUMN.test(key) ? "keep" : "text";
};

const LETTERS = /\p{L}/u;

const withCaseOf = (original: string, replacement: string) => {
    if (!LETTERS.test(original)) {
        return replacement;
    }
    if (original === original.toUpperCase()) {
        return replacement.toUpperCase();
    }
    return original === original.toLowerCase() ? replacement.toLowerCase() : replacement;
};

const withSpacingOf = (original: string, replacement: string) =>
    `${/^\s*/u.exec(original)?.[0] ?? ""}${replacement}${/\s*$/u.exec(original)?.[0] ?? ""}`;

// A per-file factor keeps equal amounts equal and Bs = USD x rate true, while no amount stays as written.
const randomFactor = () => {
    const percent = randomInt(60, 141);
    return (percent >= 95 && percent <= 105 ? percent + 20 : percent) / 100;
};

const scramble = (digits: string) => digits.replaceAll(/[1-9]/gu, () => String(randomInt(1, 10)));

/**
 * Builds the cell rewrite for one header-first table: accounts become "Cuenta N" (keeping any currency word),
 * free text keeps words the kept columns use and account names it mentions, and amounts scale by one factor.
 */
export function tableAnonymizer(table: readonly (readonly string[])[]) {
    const [header = [], ...rows] = table;
    const roles = header.map(roleOf);
    const valuesOf = (role: Role) =>
        rows.flatMap((row) => roles.flatMap((cellRole, index) => (cellRole === role ? [row[index] ?? ""] : [])));
    const keptWords = new Set([...header, ...valuesOf("keep")].flatMap((value) => normalizeLabel(value).split(" ")));
    const separator: DecimalSeparator = detectDecimalSeparator(valuesOf("amount"));
    const factor = randomFactor();
    const replaced = new Set<string>();

    const accountNames = new Map<string, string>();
    const account = (value: string) => {
        const trimmed = value.trim();
        if (trimmed === "") {
            return value;
        }
        const key = normalizeLabel(trimmed);
        let base = accountNames.get(key);
        if (base === undefined) {
            base = `Cuenta ${accountNames.size + 1}`;
            const currency = guessTuCajaCurrency(trimmed);
            if (currency !== null && guessTuCajaCurrency(`${base} ${currency}`) === currency) {
                base = `${base} ${currency}`;
            }
            accountNames.set(key, base);
            for (const word of key.split(" ").filter((part) => !keptWords.has(part))) {
                replaced.add(word);
            }
        }
        return withSpacingOf(value, withCaseOf(trimmed, base));
    };
    for (const value of valuesOf("account")) {
        account(value);
    }
    const accountWords = [...accountNames.keys()]
        .map((key) => key.split(" "))
        .toSorted((left, right) => right.length - left.length);

    const words = new Map<string, string>();
    const word = (token: string) => {
        const [, lead = "", core = "", tail = ""] = /^(\P{L}*)(.*?)(\P{L}*)$/u.exec(token) ?? [];
        const key = normalizeLabel(core);
        if (core === "" || key.length <= 2 || keptWords.has(key)) {
            return `${scramble(lead)}${core}${scramble(tail)}`;
        }
        let pseudonym = words.get(key);
        if (pseudonym === undefined) {
            pseudonym = `nota${words.size + 1}`;
            words.set(key, pseudonym);
            replaced.add(key);
        }
        return `${scramble(lead)}${withCaseOf(core, pseudonym)}${scramble(tail)}`;
    };

    // Notes can name another account (Rial reads transfers that way), so those spans map to the account's pseudonym.
    const text = (value: string) => {
        const tokens = value.split(/(\s+)/u);
        const output: string[] = [];
        for (let index = 0; index < tokens.length; index += 1) {
            const token = tokens[index] ?? "";
            if (/^\s*$/u.test(token)) {
                output.push(token);
                continue;
            }
            const span = (length: number) =>
                tokens
                    .slice(index, index + length * 2 - 1)
                    .filter((_, at) => at % 2 === 0)
                    .map(normalizeLabel);
            const named = accountWords.find((name) => span(name.length).join(" ") === name.join(" "));
            if (named === undefined) {
                output.push(word(token));
                continue;
            }
            const original = tokens.slice(index, index + named.length * 2 - 1).join("");
            output.push(account(original));
            index += named.length * 2 - 2;
        }
        return output.join("");
    };

    const amount = (value: string) => {
        const first = value.search(/\d/u);
        const last = value.length - [...value].toReversed().findIndex((character) => /\d/u.test(character));
        const parsed = first < 0 ? null : parseCsvAmount(value.slice(first, last), separator);
        if (parsed === null || parsed === 0) {
            return value;
        }
        const figure = value.slice(first, last);
        const group = separator === "." ? "," : ".";
        const at = figure.lastIndexOf(separator);
        const decimals =
            at !== -1 && figure.indexOf(separator) === at && figure.lastIndexOf(group) < at
                ? figure.length - at - 1
                : 0;
        const [whole = "", fraction] = Math.max(Math.abs(parsed) * factor, 10 ** -decimals)
            .toFixed(decimals)
            .split(".");
        const grouped = figure.includes(group) ? whole.replaceAll(/\B(?=(?:\d{3})+$)/gu, group) : whole;
        return `${value.slice(0, first)}${fraction === undefined ? grouped : `${grouped}${separator}${fraction}`}${value.slice(last)}`;
    };

    const number = (value: string) => {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed === 0 || /e/iu.test(value)) {
            return value;
        }
        const decimals = value.split(".")[1]?.length ?? 0;
        return (Math.sign(parsed) * Math.max(Math.abs(parsed) * factor, 10 ** -decimals)).toFixed(decimals);
    };

    // Totals rows under the data (Rial's "Total ingresos,300.00") are short and carry amounts in any column.
    const isFooter = (row: number) => row > 0 && (table[row]?.filter(Boolean).length ?? 0) * 2 < header.length;

    const cell = (row: number, column: number, value: string) => {
        if (isFooter(row)) {
            return amount(value);
        }
        const role = row === 0 ? "keep" : (roles[column] ?? "text");
        if (role === "account") {
            return account(value);
        }
        if (role === "amount") {
            return amount(value);
        }
        return role === "text" ? text(value) : value;
    };

    return { cell, number, replaced, roleAt: (column: number) => roles[column] ?? "text" };
}

function scanCsv(source: string, delimiter: string, onField: (value: string, quoted: boolean, end: string) => void) {
    let index = 0;
    while (index <= source.length) {
        let value = "";
        const quoted = source[index] === '"';
        if (quoted) {
            index += 1;
            while (index < source.length) {
                if (source[index] === '"') {
                    if (source[index + 1] !== '"') {
                        index += 1;
                        break;
                    }
                    index += 1;
                }
                value += source[index];
                index += 1;
            }
        }
        while (index < source.length && !/[\r\n]/u.test(source[index] ?? "") && source[index] !== delimiter) {
            value += source[index];
            index += 1;
        }
        const end = source.startsWith("\r\n", index) ? "\r\n" : (source[index] ?? "");
        onField(value, quoted, end);
        index += Math.max(end.length, 1);
        if (index >= source.length && end !== delimiter) {
            break;
        }
    }
}

export function anonymizeCsv(bytes: Uint8Array): Anonymized {
    const decoded = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    const bom = decoded.startsWith("﻿") ? "﻿" : "";
    const source = decoded.slice(bom.length);
    const firstLine = source.split(/\r?\n/u, 1)[0] ?? "";
    const delimiter =
        [",", ";", "\t"].toSorted((left, right) => firstLine.split(right).length - firstLine.split(left).length)[0] ??
        ",";

    const table: string[][] = [[]];
    scanCsv(source, delimiter, (value, _quoted, end) => {
        table.at(-1)?.push(value);
        if (end !== delimiter && end !== "") {
            table.push([]);
        }
    });

    const anonymizer = tableAnonymizer(table);
    let output = bom;
    let row = 0;
    let column = 0;
    scanCsv(source, delimiter, (value, quoted, end) => {
        const next = anonymizer.cell(row, column, value);
        const needsQuotes = quoted || next.includes(delimiter) || next.includes('"') || /[\r\n]/u.test(next);
        output += `${needsQuotes ? `"${next.replaceAll('"', '""')}"` : next}${end}`;
        if (end === delimiter) {
            column += 1;
        } else {
            row += 1;
            column = 0;
        }
    });
    return { bytes: strToU8(output), replaced: anonymizer.replaced, review: [] };
}

const ROW = /<(?:\w+:)?row\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?row>)/gu;
const CELL = /<((?:\w+:)?)c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/gu;
const VALUE = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/u;
const INLINE = /<(?:\w+:)?is\b[^>]*>([\s\S]*?)<\/(?:\w+:)?is>/u;
const TEXT_RUN = /<(?:\w+:)?t(?:\s[^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?t>/gu;
const PHONETIC = /<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/gu;
const SHARED_STRING = /<(?:\w+:)?si(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/gu;
const ATTRIBUTE = (name: string) => new RegExp(String.raw`\b${name}\s*=\s*["']([^"']*)["']`, "u");
const SHEET = /^xl\/worksheets\/[^/]+\.xml$/u;
const PERSONAL_PROPERTY =
    /<((?:\w+:)?(?:creator|lastModifiedBy|title|subject|keywords|description|Company|Manager))\b([^>]*)>[\s\S]*?<\/\1>/gu;
// Parts every workbook carries that hold no cell text; anything else is listed for a person to read.
const STRUCTURAL =
    /^(?:\[Content_Types\]\.xml|_rels\/.*|xl\/_rels\/.*|xl\/workbook\.xml|xl\/styles\.xml|xl\/theme\/.*|xl\/worksheets\/_rels\/.*)$/u;

const decodeXml = (text: string) =>
    text.replaceAll(/&(#x[\da-f]+|#\d+|amp|apos|gt|lt|quot);/giu, (entity, body: string) => {
        const named = new Map([
            ["amp", "&"],
            ["apos", "'"],
            ["gt", ">"],
            ["lt", "<"],
            ["quot", '"'],
        ]).get(body.toLowerCase());
        if (named !== undefined) {
            return named;
        }
        const code = body.startsWith("#x") ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    });
const encodeXml = (text: string) =>
    text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const runsOf = (xml: string) =>
    decodeXml([...xml.replaceAll(PHONETIC, "").matchAll(TEXT_RUN)].map((match) => match[1] ?? "").join(""));
const columnOf = (reference: string) =>
    [...(/^[A-Z]+/iu.exec(reference)?.[0].toUpperCase() ?? "")].reduce(
        (total, letter) => total * 26 + (letter.codePointAt(0) ?? 64) - 64,
        0
    ) - 1;

interface SheetCell {
    column: number;
    text: string;
    type: string;
}

const readCell = (attributes: string, body: string, shared: readonly string[]): SheetCell => {
    const type = ATTRIBUTE("t").exec(attributes)?.[1] ?? "n";
    const value = decodeXml(VALUE.exec(body)?.[1] ?? "");
    const column = columnOf(ATTRIBUTE("r").exec(attributes)?.[1] ?? "");
    if (type === "s") {
        return { column, text: shared[Number(value)] ?? "", type };
    }
    return { column, text: type === "inlineStr" ? runsOf(INLINE.exec(body)?.[1] ?? "") : value, type };
};

export function anonymizeXlsx(bytes: Uint8Array): Anonymized {
    const entries = unzipSync(bytes);
    const sharedPath = Object.keys(entries).find((path) => /^xl\/sharedStrings\.xml$/iu.test(path));
    const shared =
        sharedPath === undefined
            ? []
            : [...strFromU8(entries[sharedPath] ?? new Uint8Array()).matchAll(SHARED_STRING)].map((match) =>
                  runsOf(match[1] ?? "")
              );
    const nextShared: string[] = [];
    const sharedIndex = new Map<string, number>();
    const share = (text: string) => {
        let index = sharedIndex.get(text);
        if (index === undefined) {
            index = nextShared.push(text) - 1;
            sharedIndex.set(text, index);
        }
        return index;
    };
    const replaced = new Set<string>();
    const output: Record<string, Uint8Array> = {};
    const review: string[] = [];

    for (const [path, data] of Object.entries(entries)) {
        if (SHEET.test(path)) {
            const xml = strFromU8(data);
            const rows = [...xml.matchAll(ROW)].map((row) =>
                [...row[0].matchAll(CELL)].map((cell) => readCell(cell[2] ?? "", cell[3] ?? "", shared))
            );
            const table = rows.map((cells) => {
                const values: string[] = [];
                for (const cell of cells) {
                    values[cell.column] = cell.text;
                }
                return Array.from(values, (value) => value ?? "");
            });
            const anonymizer = tableAnonymizer(table);
            let rowIndex = -1;
            const rewritten = xml.replaceAll(ROW, (row) => {
                rowIndex += 1;
                return row.replaceAll(CELL, (whole, prefix: string, attributes: string, body: string | undefined) => {
                    if (body === undefined) {
                        return whole;
                    }
                    const cell = readCell(attributes, body, shared);
                    if (cell.type === "s") {
                        const next = anonymizer.cell(rowIndex, cell.column, cell.text);
                        return whole.replace(VALUE, (value) => value.replace(/>[\s\S]*?</u, `>${share(next)}<`));
                    }
                    if (cell.type === "inlineStr") {
                        const next = encodeXml(anonymizer.cell(rowIndex, cell.column, cell.text));
                        return `<${prefix}c${attributes}><${prefix}is><${prefix}t xml:space="preserve">${next}</${prefix}t></${prefix}is></${prefix}c>`;
                    }
                    if (cell.type === "str") {
                        const next = encodeXml(anonymizer.cell(rowIndex, cell.column, cell.text));
                        return whole.replace(VALUE, (value) => value.replace(/>[\s\S]*?</u, `>${next}<`));
                    }
                    if (cell.type === "n" && rowIndex > 0 && anonymizer.roleAt(cell.column) === "amount") {
                        return whole.replace(VALUE, (value) =>
                            value.replace(/>[\s\S]*?</u, `>${anonymizer.number(cell.text)}<`)
                        );
                    }
                    return whole;
                });
            });
            for (const word of anonymizer.replaced) {
                replaced.add(word);
            }
            output[path] = strToU8(rewritten);
        } else if (path.startsWith("docProps/")) {
            output[path] = strToU8(strFromU8(data).replaceAll(PERSONAL_PROPERTY, "<$1$2></$1>"));
        } else if (path !== sharedPath) {
            output[path] = data;
            if (!STRUCTURAL.test(path) && !path.endsWith("/")) {
                review.push(path);
            }
        }
    }
    if (sharedPath !== undefined) {
        const items = nextShared.map((text) => `<si><t xml:space="preserve">${encodeXml(text)}</t></si>`).join("");
        output[sharedPath] = strToU8(
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${nextShared.length}" uniqueCount="${nextShared.length}">${items}</sst>`
        );
    }
    return { bytes: zipSync(output), replaced, review };
}

/** Every replaced word of four letters or more that still appears in the fixture's text. */
export function survivingWords(anonymized: Anonymized, fixtureText: string): string[] {
    const haystack = ` ${normalizeLabel(fixtureText)} `;
    return [...anonymized.replaced].filter(
        (word) => word.length >= 4 && !/^(?:cuenta|nota\d+)$/u.test(word) && haystack.includes(` ${word} `)
    );
}
