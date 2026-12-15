import { randomInt } from "node:crypto";

import { detectDecimalSeparator, parseCsvAmount } from "@outlayr/money/csv-read";
import type { DecimalSeparator } from "@outlayr/money/csv-read";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

import { normalizeLabel } from "../src/matching";
import { guessTuCajaCurrency } from "../src/sources/tu-caja";

export type Anonymized =
    | {
          ok: true;
          bytes: Uint8Array;
          /** Original words that were replaced; none may survive into the fixture. */
          replaced: ReadonlySet<string>;
      }
    | { ok: false; reason: string };

type Role = "keep" | "amount" | "account" | "text";

// Parsers key on these columns (types, categories, days, currencies), so they stay as written.
const KEPT_COLUMN = /^(?:fecha|hora|tipo|categoria|subcategoria|moneda|tasa|compartido|estado)$/u;
// Short words that name nobody; any other word of a note is replaced, however short.
const STOPWORDS = new Set(["a", "al", "de", "del", "e", "el", "en", "la", "lo", "las", "los", "o", "u", "un", "y"]);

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

// A per-file factor keeps equal amounts equal and Bs = USD x rate true.
const randomFactor = () => {
    const percent = randomInt(60, 141);
    return (percent >= 95 && percent <= 105 ? percent + 20 : percent) / 100;
};

const scramble = (digits: string) => digits.replaceAll(/[1-9]/gu, () => String(randomInt(1, 10)));

// Rounding back to the written precision can land on the original (0.01, 1), so nudge it one unit away.
const unlike = (original: string, scaled: number, decimals: number, format: (value: number) => string) => {
    const formatted = format(scaled);
    if (formatted !== original) {
        return formatted;
    }
    return format(scaled + 10 ** -decimals);
};

/**
 * Builds the cell rewrite for one header-first table: accounts become "Cuenta N" (keeping a currency word the
 * reader keys on), notes keep only words the kept columns use and the accounts they name, amounts scale by one factor.
 */
export function tableAnonymizer(
    table: readonly (readonly string[])[],
    isNumeric: (row: number, column: number) => boolean = () => false
) {
    const [header = [], ...rows] = table;
    const roles = header.map(roleOf);
    const valuesOf = (role: Role, textOnly = false) =>
        rows.flatMap((row, at) =>
            roles.flatMap((cellRole, column) =>
                cellRole === role && !(textOnly && isNumeric(at + 1, column)) ? [row[column] ?? ""] : []
            )
        );
    const keptWords = new Set([...header, ...valuesOf("keep")].flatMap((value) => normalizeLabel(value).split(" ")));
    // Numeric cells are dot-decimal whatever the locale, as the Tu Caja reader assumes, so only text cells vote.
    const separator: DecimalSeparator = detectDecimalSeparator(valuesOf("amount", true));
    const factor = randomFactor();
    const replaced = new Set<string>();

    const bases = new Map<string, string>();
    const pseudonyms = new Map<string, string>();
    const used = new Set<string>();
    const account = (value: string) => {
        const trimmed = value.trim();
        if (trimmed === "") {
            return value;
        }
        let pseudonym = pseudonyms.get(trimmed);
        if (pseudonym === undefined) {
            const key = normalizeLabel(trimmed);
            let base = bases.get(key);
            if (base === undefined) {
                base = `Cuenta ${bases.size + 1}`;
                const currency = guessTuCajaCurrency(trimmed);
                if (currency !== null && guessTuCajaCurrency(`${base} ${currency}`) === currency) {
                    base = `${base} ${currency}`;
                }
                bases.set(key, base);
                const kept = new Set([...keptWords, ...normalizeLabel(base).split(" ")]);
                for (const word of key.split(" ").filter((part) => !kept.has(part))) {
                    replaced.add(word);
                }
            }
            // Readers tell accounts apart by exact title, so two titles never share a pseudonym.
            pseudonym = withCaseOf(trimmed, base);
            for (let suffix = 2; used.has(pseudonym); suffix += 1) {
                pseudonym = withCaseOf(trimmed, `${base} v${suffix}`);
            }
            used.add(pseudonym);
            pseudonyms.set(trimmed, pseudonym);
        }
        return withSpacingOf(value, pseudonym);
    };
    for (const value of valuesOf("account")) {
        account(value);
    }
    const accountWords = [...bases.keys()]
        .map((key) => key.split(" "))
        .toSorted((left, right) => right.length - left.length);

    const words = new Map<string, string>();
    const word = (token: string) => {
        const [, lead = "", core = "", tail = ""] = /^(\P{L}*)(.*?)(\P{L}*)$/u.exec(token) ?? [];
        const key = normalizeLabel(core);
        if (core === "" || STOPWORDS.has(key) || keptWords.has(key)) {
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
            output.push(account(tokens.slice(index, index + named.length * 2 - 1).join("")));
            index += named.length * 2 - 2;
        }
        return output.join("");
    };

    const amount = (value: string) => {
        const first = value.search(/\d/u);
        if (first === -1) {
            return text(value);
        }
        const last = value.length - [...value].toReversed().findIndex((character) => /\d/u.test(character));
        const figure = value.slice(first, last);
        const parsed = parseCsvAmount(figure, separator);
        if (parsed === null || parsed === 0) {
            return `${text(value.slice(0, first))}${scramble(figure)}${text(value.slice(last))}`;
        }
        const group = separator === "." ? "," : ".";
        const at = figure.lastIndexOf(separator);
        const decimals =
            at !== -1 && figure.indexOf(separator) === at && figure.lastIndexOf(group) < at
                ? figure.length - at - 1
                : 0;
        const format = (scaled: number) => {
            const [whole = "", fraction] = Math.max(scaled, 10 ** -decimals)
                .toFixed(decimals)
                .split(".");
            const grouped = figure.includes(group) ? whole.replaceAll(/\B(?=(?:\d{3})+$)/gu, group) : whole;
            return fraction === undefined ? grouped : `${grouped}${separator}${fraction}`;
        };
        return `${value.slice(0, first)}${unlike(figure, Math.abs(parsed) * factor, decimals, format)}${value.slice(last)}`;
    };

    const number = (value: string) => {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed === 0) {
            return scramble(value);
        }
        const [mantissa = "", exponent] = value.toLowerCase().split("e");
        const decimals = (mantissa.split(".")[1]?.length ?? 0) - Number(exponent ?? 0);
        const digits = Math.min(Math.max(decimals, 0), 15);
        const format = (scaled: number) => (Math.sign(parsed) * scaled).toFixed(digits);
        return unlike(Number(value).toFixed(digits), Math.abs(parsed) * factor, digits, format);
    };

    // Rial's totals rows ("Total ingresos,300.00") have a few fields where data rows have one per header.
    const isFooter = (row: number) => row > 0 && (table[row]?.length ?? 0) * 2 < header.length;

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

    return {
        cell,
        number,
        recognized: roles.includes("account") && roles.includes("amount"),
        replaced,
        roleAt: (row: number, column: number) => (isFooter(row) ? "amount" : (roles[column] ?? "text")),
    };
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
    if (!anonymizer.recognized) {
        return { ok: false, reason: "the first row names no account and amount columns" };
    }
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
    return { bytes: strToU8(output), ok: true, replaced: anonymizer.replaced };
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
const SHARED_STRINGS = /^xl\/sharedStrings\.xml$/u;
// Parts that hold no text of their own. A workbook with anything else (comments, links, more sheets) is refused.
const STRUCTURAL =
    /^(?:\[Content_Types\]\.xml|_rels\/\.rels|xl\/_rels\/workbook\.xml\.rels|xl\/styles\.xml|xl\/theme\/[^/]+\.xml)$/u;
// Formulas, links and print headers can carry text the cached values do not show.
const SHEET_EXTRAS =
    /<((?:\w+:)?(?:f|hyperlinks|headerFooter|legacyDrawing|drawing|picture|oleObjects|controls|extLst))\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)/gu;
const WORKBOOK_EXTRAS =
    /<((?:\w+:)?(?:definedNames|extLst|fileVersion|workbookPr))\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)/gu;
const DOC_PROPS = /<(?:\w+:)?(?:Relationship|Override)\b[^>]*docProps\/[^>]*\/>/gu;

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
const columnOf = (reference: string | undefined) =>
    reference === undefined || !/^[A-Z]/iu.test(reference)
        ? null
        : [...(/^[A-Z]+/iu.exec(reference)?.[0].toUpperCase() ?? "")].reduce(
              (total, letter) => total * 26 + (letter.codePointAt(0) ?? 64) - 64,
              0
          ) - 1;

interface SheetCell {
    column: number;
    text: string;
    type: string;
}

// Mirrors xlsx-read: a cell without a reference follows the previous one, and a row with no text is skipped.
function readRow(row: string, shared: readonly string[]): SheetCell[] {
    let next = 0;
    return [...row.matchAll(CELL)].map((match) => {
        const attributes = match[2] ?? "";
        const body = match[3] ?? "";
        const type = ATTRIBUTE("t").exec(attributes)?.[1] ?? "n";
        const column = columnOf(ATTRIBUTE("r").exec(attributes)?.[1]) ?? next;
        next = column + 1;
        const value = decodeXml(VALUE.exec(body)?.[1] ?? "");
        if (type === "s") {
            return { column, text: shared[Number.parseInt(value.trim(), 10)] ?? "", type };
        }
        return { column, text: type === "inlineStr" ? runsOf(INLINE.exec(body)?.[1] ?? "") : value, type };
    });
}

const replaceValue = (cell: string, next: string) =>
    cell.replace(VALUE, (value) => value.replace(/>[\s\S]*?</u, `>${next}<`));

export function anonymizeXlsx(bytes: Uint8Array): Anonymized {
    const entries = unzipSync(bytes);
    const paths = Object.keys(entries).filter((path) => !path.endsWith("/"));
    const sheets = paths.filter((path) => SHEET.test(path));
    const unknown = paths.filter(
        (path) =>
            !SHEET.test(path) &&
            !SHARED_STRINGS.test(path) &&
            !STRUCTURAL.test(path) &&
            path !== "xl/workbook.xml" &&
            !path.startsWith("docProps/")
    );
    if (sheets.length !== 1 || unknown.length > 0) {
        return {
            ok: false,
            reason: `only one sheet and no other parts are supported; found ${sheets.length} sheets and ${unknown.join(", ") || "no other parts"}`,
        };
    }
    const [sheetPath = ""] = sheets;
    const sharedPath = paths.find((path) => SHARED_STRINGS.test(path));
    const shared =
        sharedPath === undefined
            ? []
            : [...strFromU8(entries[sharedPath] ?? new Uint8Array()).matchAll(SHARED_STRING)].map((match) =>
                  runsOf(match[1] ?? "")
              );

    const xml = strFromU8(entries[sheetPath] ?? new Uint8Array()).replaceAll(SHEET_EXTRAS, "");
    const rows = [...xml.matchAll(ROW)].map((match) => readRow(match[0], shared));
    const filled = rows.filter((cells) => cells.some((cell) => cell.text !== ""));
    const table = filled.map((cells) => {
        const values: string[] = [];
        for (const cell of cells) {
            values[cell.column] = cell.text;
        }
        return Array.from(values, (value) => value ?? "");
    });
    const numeric = (row: number, column: number) => filled[row]?.find((cell) => cell.column === column)?.type === "n";
    const anonymizer = tableAnonymizer(table, numeric);
    if (!anonymizer.recognized) {
        return { ok: false, reason: "the first row names no account and amount columns" };
    }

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
    let rowIndex = -1;
    const rewritten = xml.replaceAll(ROW, (row) => {
        const cells = readRow(row, shared);
        if (!cells.some((cell) => cell.text !== "")) {
            return row;
        }
        rowIndex += 1;
        let at = 0;
        return row.replaceAll(CELL, (whole, prefix: string, attributes: string, body: string | undefined) => {
            const cell = cells[at];
            at += 1;
            if (body === undefined || cell === undefined) {
                return whole;
            }
            if (cell.type === "b" || cell.type === "e") {
                return whole;
            }
            if (cell.type === "n") {
                const role = rowIndex === 0 ? "keep" : anonymizer.roleAt(rowIndex, cell.column);
                if (role === "amount") {
                    return replaceValue(whole, anonymizer.number(cell.text));
                }
                return role === "keep" ? whole : replaceValue(whole, scramble(cell.text));
            }
            const next = anonymizer.cell(rowIndex, cell.column, cell.text);
            if (cell.type === "s") {
                return replaceValue(whole, String(share(next)));
            }
            if (cell.type === "inlineStr") {
                return `<${prefix}c${attributes}><${prefix}is><${prefix}t xml:space="preserve">${encodeXml(next)}</${prefix}t></${prefix}is></${prefix}c>`;
            }
            return replaceValue(whole, encodeXml(next));
        });
    });

    const output: Record<string, Uint8Array> = {};
    for (const path of paths) {
        const data = entries[path] ?? new Uint8Array();
        if (path === sheetPath) {
            output[path] = strToU8(rewritten);
        } else if (path === "xl/workbook.xml") {
            output[path] = strToU8(
                strFromU8(data)
                    .replaceAll(WORKBOOK_EXTRAS, "")
                    .replace(/(<(?:\w+:)?sheet\b[^>]*?\bname\s*=\s*)(["'])[^"']*\2/u, "$1$2Hoja1$2")
            );
        } else if (path === "[Content_Types].xml" || path === "_rels/.rels") {
            output[path] = strToU8(strFromU8(data).replaceAll(DOC_PROPS, ""));
        } else if (STRUCTURAL.test(path)) {
            output[path] = data;
        }
    }
    if (sharedPath !== undefined) {
        const items = nextShared.map((text) => `<si><t xml:space="preserve">${encodeXml(text)}</t></si>`).join("");
        output[sharedPath] = strToU8(
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${nextShared.length}" uniqueCount="${nextShared.length}">${items}</sst>`
        );
    }
    return { bytes: zipSync(output), ok: true, replaced: anonymizer.replaced };
}

/** Every replaced word of four letters or more that still appears in the fixture's text. */
export function survivingWords(replaced: ReadonlySet<string>, fixtureText: string): string[] {
    const haystack = ` ${normalizeLabel(fixtureText)} `;
    return [...replaced].filter(
        (word) => word.length >= 4 && !/^(?:cuenta|nota\d+)$/u.test(word) && haystack.includes(` ${word} `)
    );
}
